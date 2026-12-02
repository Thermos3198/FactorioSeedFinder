-- Factorio 2.1.26 Persistent Seed Probe Scenario
-- Communicates via RCON command /fsf <json> and writes structured JSON to script-output/

local surface_seq = 0

local function next_surface_name(prefix)
  surface_seq = surface_seq + 1
  return string.format("fsf_%s_%d", prefix, surface_seq)
end

local function write_result(req_id, payload)
  local filename = string.format("fsf_res_%s.json", tostring(req_id or "0"))
  helpers.write_file(filename, helpers.table_to_json(payload), false, 0)
  return filename
end

local function safe_delete_surface(surface)
  if surface and surface.valid then
    game.delete_surface(surface)
  end
end

script.on_init(function()
  game.speed = 100
end)

local function deep_copy(orig)
  if type(orig) ~= "table" then return orig end
  local copy = {}
  for k, v in pairs(orig) do
    copy[k] = deep_copy(v)
  end
  return copy
end

local function mgs_to_table(mgs)
  if not mgs then return {} end
  if type(mgs) == "table" then return deep_copy(mgs) end
  local out = {
    seed = mgs.seed,
    width = mgs.width,
    height = mgs.height,
    starting_area = mgs.starting_area,
    peaceful_mode = mgs.peaceful_mode,
    no_enemies_mode = mgs.no_enemies_mode,
    default_enable_all_autoplace_controls = mgs.default_enable_all_autoplace_controls
  }
  local ok_ac, ac = pcall(function() return mgs.autoplace_controls end)
  if ok_ac and ac then
    local ac_tbl = {}
    for k, v in pairs(ac) do
      ac_tbl[k] = {
        frequency = v.frequency or 1,
        size = v.size or 1,
        richness = v.richness or 1
      }
    end
    out.autoplace_controls = ac_tbl
  end
  local ok_as, as = pcall(function() return mgs.autoplace_settings end)
  if ok_as and as then out.autoplace_settings = deep_copy(as) end
  local ok_cs, cs = pcall(function() return mgs.cliff_settings end)
  if ok_cs and cs then out.cliff_settings = deep_copy(cs) end
  local ok_pe, pe = pcall(function() return mgs.property_expression_names end)
  if ok_pe and pe then out.property_expression_names = deep_copy(pe) end
  local ok_sp, sp = pcall(function() return mgs.starting_points end)
  if ok_sp and sp then out.starting_points = deep_copy(sp) end
  local ok_ts, ts = pcall(function() return mgs.territory_settings end)
  if ok_ts and ts then out.territory_settings = deep_copy(ts) end
  return out
end

-- Verified Factorio 2.1.26 Space Age planetary seed offsets relative to Nauvis seed.
-- Unknown modded planets fall back to dynamic measurement without spawning core surfaces at startup.
local CORE_PLANET_DELTAS = {
  nauvis = 0,
  vulcanus = 1249812791,
  fulgora = 2967579010,
  gleba = 3215082971,
  aquilo = 3111799872
}
local PLANET_SEED_DELTAS = {}

local function get_planet_seed_delta(planet_name)
  local core = CORE_PLANET_DELTAS[planet_name]
  if core ~= nil then return core end
  if PLANET_SEED_DELTAS[planet_name] ~= nil then
    return PLANET_SEED_DELTAS[planet_name]
  end
  local pl = game.planets[planet_name]
  if not pl then
    PLANET_SEED_DELTAS[planet_name] = 0
    return 0
  end
  local base_seed = game.default_map_gen_settings.seed
  local had_surface = (pl.surface ~= nil)
  local surf = pl.surface or pl.create_surface()
  local p_seed = surf.map_gen_settings.seed
  local delta = (p_seed - base_seed) % 4294967296
  PLANET_SEED_DELTAS[planet_name] = delta
  if not had_surface then
    safe_delete_surface(surf)
  end
  return delta
end

local function merge_planet_mgs(planet_name, base_mgs, target_seed, strip_decoratives)
  local planet = game.planets[planet_name]
  local mgs
  if planet and planet.prototype and planet.prototype.map_gen_settings then
    mgs = mgs_to_table(planet.prototype.map_gen_settings)
  else
    mgs = mgs_to_table(game.default_map_gen_settings)
  end

  if base_mgs then
    if base_mgs.width ~= nil then mgs.width = base_mgs.width end
    if base_mgs.height ~= nil then mgs.height = base_mgs.height end
    if base_mgs.starting_area ~= nil then mgs.starting_area = base_mgs.starting_area end
    if base_mgs.peaceful_mode ~= nil then mgs.peaceful_mode = base_mgs.peaceful_mode end
    if base_mgs.no_enemies_mode ~= nil then mgs.no_enemies_mode = base_mgs.no_enemies_mode end
    if base_mgs.starting_points ~= nil then mgs.starting_points = deep_copy(base_mgs.starting_points) end
    if planet_name == "nauvis" then
      if base_mgs.cliff_settings ~= nil then mgs.cliff_settings = deep_copy(base_mgs.cliff_settings) end
      if base_mgs.property_expression_names ~= nil then mgs.property_expression_names = deep_copy(base_mgs.property_expression_names) end
    end
    if base_mgs.autoplace_controls and mgs.autoplace_controls then
      for ctrl_name, ctrl_val in pairs(base_mgs.autoplace_controls) do
        if mgs.autoplace_controls[ctrl_name] ~= nil then
          mgs.autoplace_controls[ctrl_name] = deep_copy(ctrl_val)
        end
      end
    end
  end

  if strip_decoratives ~= false and type(mgs.autoplace_settings) == "table" then
    mgs.autoplace_settings.decorative = {
      treat_missing_as_default = false,
      settings = {}
    }
  end

  local delta = get_planet_seed_delta(planet_name)
  mgs.seed = (target_seed + delta) % 4294967296
  return mgs
end

-- Cache parsed MGS templates per (mgs_json, planet) so batch loops never re-copy LuaStruct userdata
local MGS_CACHE = {}
local MGS_CACHE_COUNT = 0
local BASE_MGS_PARSED_CACHE = {}

local function get_base_mgs(raw_json)
  local key = (type(raw_json) == "string" and raw_json ~= "") and raw_json or "__default__"
  local hit = BASE_MGS_PARSED_CACHE[key]
  if hit ~= nil then return hit, key end
  local parsed
  if key == "__default__" then
    parsed = mgs_to_table(game.default_map_gen_settings)
  else
    parsed = helpers.json_to_table(key) or mgs_to_table(game.default_map_gen_settings)
  end
  BASE_MGS_PARSED_CACHE[key] = parsed
  return parsed, key
end

local function get_cached_planet_mgs(cache_key, planet_name, base_mgs)
  local pkey = cache_key .. "::" .. planet_name
  local entry = MGS_CACHE[pkey]
  if entry then return entry end

  if MGS_CACHE_COUNT > 24 then
    MGS_CACHE = {}
    MGS_CACHE_COUNT = 0
  end

  local merged = merge_planet_mgs(planet_name, base_mgs, 1, true)
  local orig_w = (base_mgs and base_mgs.width) or merged.width or 0
  local orig_h = (base_mgs and base_mgs.height) or merged.height or 0
  entry = {
    tpl = merged,
    orig_width = orig_w,
    orig_height = orig_h,
    has_territories = (merged.territory_settings ~= nil),
    delta = get_planet_seed_delta(planet_name),
    prop_support = {}
  }
  MGS_CACHE[pkey] = entry
  MGS_CACHE_COUNT = MGS_CACHE_COUNT + 1
  return entry
end

-- Persistent 0-chunk surfaces for fast Stage-1 noise evaluation via map_gen_settings mutation
local S1_SURFACES = {}

local function calc_props_on_s1(planet_name, entry, seed, prop_names, points)
  local tpl = entry.tpl
  tpl.seed = (seed + entry.delta) % 4294967296
  tpl.width = 0
  tpl.height = 0

  local s1_name = "fsf_s1_" .. planet_name
  local surf = S1_SURFACES[planet_name]
  if surf and surf.valid then
    local ok_mut = pcall(function() surf.map_gen_settings = tpl end)
    if not ok_mut then
      safe_delete_surface(surf)
      surf = game.create_surface(s1_name, tpl)
      S1_SURFACES[planet_name] = surf
    end
  else
    surf = game.surfaces[s1_name]
    if surf and surf.valid then
      pcall(function() surf.map_gen_settings = tpl end)
    else
      surf = game.create_surface(s1_name, tpl)
    end
    S1_SURFACES[planet_name] = surf
  end

  local props = surf.calculate_tile_properties(prop_names, points)
  return props
end

local TILE_META_CACHE = {}

local function build_tile_meta(tile_proto)
  local name = tile_proto.name
  local cached = TILE_META_CACHE[name]
  if cached then return cached end

  local mc = tile_proto.map_color or { r = 0.2, g = 0.2, b = 0.2 }
  local r = mc.r or mc[1] or 0.2
  local g = mc.g or mc[2] or 0.2
  local b = mc.b or mc[3] or 0.2
  if r <= 1 and g <= 1 and b <= 1 then
    r = math.floor(r * 255 + 0.5)
    g = math.floor(g * 255 + 0.5)
    b = math.floor(b * 255 + 0.5)
  else
    r = math.floor(r + 0.5)
    g = math.floor(g + 0.5)
    b = math.floor(b + 0.5)
  end

  local mask = tile_proto.collision_mask
  local layers = mask and mask.layers or mask or {}

  -- TileCategory enum mirror:
  -- 0 = BuildableLand, 1 = WaterOrLava, 2 = ShallowRailOcean, 3 = DeepOcean,
  -- 4 = WetlandNeedsLandfill, 5 = SnowNeedsConcrete, 6 = FertileYumako, 7 = FertileJellynut
  local cat = 0
  if name == "natural-yumako-soil" then
    cat = 6
  elseif name == "natural-jellynut-soil" then
    cat = 7
  elseif name == "wetland-yumako" then
    cat = 6
  elseif name == "wetland-jellynut" then
    cat = 7
  elseif name == "oil-ocean-shallow" or name == "oil-ocean-shallow-2" then
    cat = 2
  elseif name == "oil-ocean-deep" or name == "oil-ocean-deep-2" then
    cat = 3
  elseif name == "lava" or name == "lava-hot" or layers["lava_tile"] then
    cat = 1
  elseif name == "ammoniacal-ocean" or name == "ammoniacal-ocean-2" or name == "brash-ice" then
    cat = 3
  elseif string.find(name, "^wetland%-") or name == "gleba-deep-lake" then
    if name == "gleba-deep-lake" then
      cat = 1
    else
      cat = 4
    end
  elseif string.find(name, "^snow%-") or name == "ice-rough" or name == "ice-smooth" then
    cat = 5
  elseif layers["water_tile"] then
    cat = 1
  elseif layers["player"] and not layers["ground_tile"] then
    cat = 1
  end

  local abs_tbl = tile_proto.absorptions_per_second
  local pol_abs = (abs_tbl and abs_tbl["pollution"]) or 0

  local meta = { r = r, g = g, b = b, cat = cat, pol_abs = pol_abs }
  TILE_META_CACHE[name] = meta
  return meta
end

local function handle_metadata(req)
  local planets = {}
  for name, _ in pairs(game.planets) do
    planets[#planets + 1] = {
      name = name,
      is_core = (name == "nauvis" or name == "vulcanus" or name == "fulgora" or name == "gleba" or name == "aquilo")
    }
  end
  table.sort(planets, function(a, b) return a.name < b.name end)

  local default_mgs = mgs_to_table(game.default_map_gen_settings)
  local default_ex = game.get_map_exchange_string()
  local ok_p, parsed_def = pcall(helpers.parse_map_exchange_string, default_ex)
  local ms_tbl = (ok_p and parsed_def and type(parsed_def.map_settings) == "table") and parsed_def.map_settings or {}

  write_result(req.req_id, {
    ok = true,
    planets = planets,
    default_exchange = default_ex,
    default_mgs_json = helpers.table_to_json(default_mgs),
    default_map_settings_json = helpers.table_to_json(ms_tbl)
  })
end

local function handle_parse_exchange(req)
  local ok_parse, parsed = pcall(helpers.parse_map_exchange_string, req.exchange_string)
  if not ok_parse or not parsed then
    write_result(req.req_id, { ok = false, error = tostring(parsed or "Invalid exchange string") })
    return
  end

  local mgs = mgs_to_table(parsed.map_gen_settings)
  local mgs_a = deep_copy(mgs)
  mgs_a.seed = 0x11223344
  local s_a = game.create_surface(next_surface_name("calA"), mgs_a)
  local ex_a = s_a.get_map_exchange_string()
  safe_delete_surface(s_a)

  local mgs_b = deep_copy(mgs)
  mgs_b.seed = 0x55667788
  local s_b = game.create_surface(next_surface_name("calB"), mgs_b)
  local ex_b = s_b.get_map_exchange_string()
  safe_delete_surface(s_b)

  local s_orig = game.create_surface(next_surface_name("calO"), mgs)
  local canonical = s_orig.get_map_exchange_string()
  safe_delete_surface(s_orig)

  write_result(req.req_id, {
    ok = true,
    seed = mgs.seed,
    map_gen_settings_json = helpers.table_to_json(mgs),
    map_settings_json = helpers.table_to_json(type(parsed.map_settings) == "table" and parsed.map_settings or {}),
    cal_ex_a = ex_a,
    cal_ex_b = ex_b,
    canonical_exchange = canonical
  })
end

local function handle_build_exchange(req)
  local mgs = req.map_gen_settings_json and helpers.json_to_table(req.map_gen_settings_json) or mgs_to_table(game.default_map_gen_settings)
  if req.seed ~= nil then
    mgs.seed = req.seed
  end
  local s = game.create_surface(next_surface_name("bex"), mgs)
  local ex = s.get_map_exchange_string()
  safe_delete_surface(s)
  write_result(req.req_id, { ok = true, exchange_string = ex })
end

-- Stage 1 polar enclosure & inner spawn points (16 inner + 36x3 perimeter = 124 pts)
local STAGE1_POINTS = {}
local STAGE1_INNER_COUNT = 16
local STAGE1_RING_ANGLES = 36
do
  for deg = 0, 315, 45 do
    local rad = deg * math.pi / 180
    local cos_a = math.cos(rad)
    local sin_a = math.sin(rad)
    STAGE1_POINTS[#STAGE1_POINTS + 1] = { cos_a * 36, sin_a * 36 }
    STAGE1_POINTS[#STAGE1_POINTS + 1] = { cos_a * 72, sin_a * 72 }
  end
  for deg = 0, 350, 10 do
    local rad = deg * math.pi / 180
    local cos_a = math.cos(rad)
    local sin_a = math.sin(rad)
    STAGE1_POINTS[#STAGE1_POINTS + 1] = { cos_a * 110, sin_a * 110 }
    STAGE1_POINTS[#STAGE1_POINTS + 1] = { cos_a * 155, sin_a * 155 }
    STAGE1_POINTS[#STAGE1_POINTS + 1] = { cos_a * 200, sin_a * 200 }
  end
end

-- Cached grids for resource / terrain / off-world noise prescreening
local NAUVIS_GRID_CACHE = {}
local function get_nauvis_s1_grid(tile_radius)
  local bound = math.max(160, tile_radius - 4)
  local key = tostring(bound)
  if NAUVIS_GRID_CACHE[key] then return NAUVIS_GRID_CACHE[key] end
  local pts = {}
  local dists = {}
  local step = 8
  for y = -bound, bound, step do
    for x = -bound, bound, step do
      pts[#pts + 1] = { x, y }
      dists[#dists + 1] = math.sqrt(x * x + y * y)
    end
  end
  local g = { pts = pts, dists = dists }
  NAUVIS_GRID_CACHE[key] = g
  return g
end

local OFFWORLD_GRID_CACHE = {}
local function get_offworld_s1_grid(tile_radius)
  local bound = math.max(156, tile_radius - 6)
  local key = tostring(bound)
  if OFFWORLD_GRID_CACHE[key] then return OFFWORLD_GRID_CACHE[key] end
  local pts = {}
  local step = 12
  for y = -bound, bound, step do
    for x = -bound, bound, step do
      pts[#pts + 1] = { x, y }
    end
  end
  local g = { pts = pts, cell_area = step * step }
  OFFWORLD_GRID_CACHE[key] = g
  return g
end

local function parse_gates(gates_arr)
  local gte_gates = {}
  local lte_gates = {}
  if type(gates_arr) ~= "table" then return gte_gates, lte_gates end
  for _, g in ipairs(gates_arr) do
    if type(g) == "table" and type(g.metric) == "string" and type(g.value) == "number" then
      if g.op == "gte" then
        if gte_gates[g.metric] == nil or g.value > gte_gates[g.metric] then
          gte_gates[g.metric] = g.value
        end
      elseif g.op == "lte" then
        if lte_gates[g.metric] == nil or g.value < lte_gates[g.metric] then
          lte_gates[g.metric] = g.value
        end
      end
    end
  end
  return gte_gates, lte_gates
end

local function check_prop_supported(planet_name, entry, seed, prop_name)
  if entry.prop_support[prop_name] ~= nil then
    return entry.prop_support[prop_name]
  end
  local ok, res = pcall(function()
    local r = calc_props_on_s1(planet_name, entry, seed, { prop_name }, { { 0, 0 } })
    return r ~= nil and r[prop_name] ~= nil
  end)
  local supported = ok and res
  entry.prop_support[prop_name] = supported
  return supported
end

local function prescreen_seed_noise(seed, cache_key, base_mgs, min_enc, gte_gates, lte_gates, active_planet_set, nauvis_chunk_radius, offworld_chunk_radius)
  -- Stage 1A: Nauvis elevation, enclosure, oil patch & starter ore noise
  if not active_planet_set or active_planet_set["nauvis"] then
    local n_entry = get_cached_planet_mgs(cache_key, "nauvis", base_mgs)
    local props = calc_props_on_s1("nauvis", n_entry, seed, { "elevation" }, STAGE1_POINTS)
    local elev = props["elevation"]
    if elev then
      local inner_land = 0
      for i = 1, STAGE1_INNER_COUNT do
        if (elev[i] or 0) > 0 then inner_land = inner_land + 1 end
      end
      if (inner_land / STAGE1_INNER_COUNT) < 0.12 then
        return false, "nauvis_flooded_spawn"
      end

      local req_enc = math.max(min_enc or 0, gte_gates["nauvis_enclosure"] or 0)
      if (lte_gates["nauvis_wall_tiles"] or 9999) <= 110 then
        req_enc = math.max(req_enc, 0.45)
      end
      if req_enc > 0 then
        local blocked_angles = 0
        local idx = STAGE1_INNER_COUNT + 1
        for _ = 1, STAGE1_RING_ANGLES do
          local e1 = elev[idx] or 0
          local e2 = elev[idx + 1] or 0
          local e3 = elev[idx + 2] or 0
          idx = idx + 3
          if e1 <= 0 or e2 <= 0 or e3 <= 0 then
            blocked_angles = blocked_angles + 1
          end
        end
        local ring_enc = blocked_angles / STAGE1_RING_ANGLES
        if ring_enc < math.max(0, req_enc - 0.25) then
          return false, "nauvis_enclosure"
        end
      end
    end

    local need_land = (gte_gates["nauvis_land_ratio"] ~= nil)
    local need_oil = ((gte_gates["nauvis_oil_yield_pct"] or 0) >= 250) or ((lte_gates["nauvis_oil_dist"] or 9999) < 420)
    local need_iron = ((lte_gates["nauvis_iron_dist"] or 9999) < 150)
    local need_copper = ((lte_gates["nauvis_copper_dist"] or 9999) < 150)

    if need_land or need_oil or need_iron or need_copper then
      local prop_list = {}
      local oil_prop = "default-crude-oil-patches"
      if need_oil and not check_prop_supported("nauvis", n_entry, seed, oil_prop) then
        need_oil = false
      end
      if need_land or need_oil then prop_list[#prop_list + 1] = "elevation" end
      if need_oil then prop_list[#prop_list + 1] = oil_prop end
      if need_iron then prop_list[#prop_list + 1] = "entity:iron-ore:probability" end
      if need_copper then prop_list[#prop_list + 1] = "entity:copper-ore:probability" end

      if #prop_list > 0 then
        local n_grid = get_nauvis_s1_grid((nauvis_chunk_radius or 7) * 32)
        local ok_ng, n_props = pcall(function()
          return calc_props_on_s1("nauvis", n_entry, seed, prop_list, n_grid.pts)
        end)
        if ok_ng and n_props then
          local ng_elev = n_props["elevation"]
          local ng_dists = n_grid.dists
          local total_pts = #n_grid.pts

          if need_land and ng_elev then
            local land_cnt = 0
            for i = 1, total_pts do
              if (ng_elev[i] or 0) > 0 then land_cnt = land_cnt + 1 end
            end
            if (land_cnt / total_pts) < (gte_gates["nauvis_land_ratio"] - 0.08) then
              return false, "nauvis_land_ratio"
            end
          end

          if need_oil and n_props[oil_prop] then
            local dp = n_props[oil_prop]
            local oil_hits = 0
            local min_oil_d = 9999
            for i = 1, total_pts do
              if (dp[i] or 0) > 0 and (not ng_elev or (ng_elev[i] or 0) > 0) then
                oil_hits = oil_hits + 1
                if ng_dists[i] < min_oil_d then min_oil_d = ng_dists[i] end
              end
            end
            if (gte_gates["nauvis_oil_yield_pct"] or 0) >= 250 and oil_hits == 0 then
              return false, "nauvis_oil_none"
            end
            if lte_gates["nauvis_oil_dist"] and min_oil_d > (lte_gates["nauvis_oil_dist"] + 28) then
              return false, "nauvis_oil_dist"
            end
          end

          if need_iron and n_props["entity:iron-ore:probability"] then
            local ip = n_props["entity:iron-ore:probability"]
            local min_d = 9999
            for i = 1, total_pts do
              if (ip[i] or 0) > 0 and ng_dists[i] < min_d then min_d = ng_dists[i] end
            end
            if min_d > (lte_gates["nauvis_iron_dist"] + 20) then
              return false, "nauvis_iron_dist"
            end
          end

          if need_copper and n_props["entity:copper-ore:probability"] then
            local cp = n_props["entity:copper-ore:probability"]
            local min_d = 9999
            for i = 1, total_pts do
              if (cp[i] or 0) > 0 and ng_dists[i] < min_d then min_d = ng_dists[i] end
            end
            if min_d > (lte_gates["nauvis_copper_dist"] + 20) then
              return false, "nauvis_copper_dist"
            end
          end
        end
      end
    end
  end

  -- Stage 1B: Lazy Off-World Noise Gates (only evaluate planets that have active Hard Gates)
  local ow_grid = get_offworld_s1_grid((offworld_chunk_radius or 6) * 32)
  local ow_pts = ow_grid.pts
  local ow_cell_area = ow_grid.cell_area

  if (not active_planet_set or active_planet_set["fulgora"]) and game.planets["fulgora"] then
    local f_max_gate = gte_gates["fulgora_max_island"] or 0
    local f_rail_gate = gte_gates["fulgora_rail_area"] or 0
    if f_max_gate >= 1500 or f_rail_gate >= 3000 then
      local f_entry = get_cached_planet_mgs(cache_key, "fulgora", base_mgs)
      local ok_f, fp = pcall(function()
        return calc_props_on_s1("fulgora", f_entry, seed, { "tile:oil-ocean-deep:probability", "tile:oil-ocean-shallow:probability" }, ow_pts)
      end)
      if ok_f and fp then
        local deep = fp["tile:oil-ocean-deep:probability"]
        local shallow = fp["tile:oil-ocean-shallow:probability"]
        if deep and shallow then
          local dry_pts = 0
          for i = 1, #ow_pts do
            if (deep[i] or 0) <= 0 and (shallow[i] or 0) <= 0 then
              dry_pts = dry_pts + 1
            end
          end
          local est_area = dry_pts * ow_cell_area
          local req_area = math.max(f_max_gate * 0.45, f_rail_gate * 0.35)
          if est_area < req_area then
            return false, "fulgora_area"
          end
        end
      end
    end
  end

  if (not active_planet_set or active_planet_set["gleba"]) and game.planets["gleba"] then
    local g_marsh_gate = lte_gates["gleba_marsh_dist"]
    if g_marsh_gate and g_marsh_gate < 300 then
      local g_entry = get_cached_planet_mgs(cache_key, "gleba", base_mgs)
      local ok_g, gp = pcall(function()
        return calc_props_on_s1("gleba", g_entry, seed, {
          "tile:natural-yumako-soil:probability",
          "tile:wetland-yumako:probability",
          "tile:natural-jellynut-soil:probability",
          "tile:wetland-jellynut:probability"
        }, ow_pts)
      end)
      if ok_g and gp then
        local ny = gp["tile:natural-yumako-soil:probability"]
        local wy = gp["tile:wetland-yumako:probability"]
        local nj = gp["tile:natural-jellynut-soil:probability"]
        local wj = gp["tile:wetland-jellynut:probability"]
        if ny and wy and nj and wj then
          local y_pts = {}
          local j_pts = {}
          for i = 1, #ow_pts do
            if (ny[i] or 0) > 0 or (wy[i] or 0) > 0 then
              y_pts[#y_pts + 1] = ow_pts[i]
            end
            if (nj[i] or 0) > 0 or (wj[i] or 0) > 0 then
              j_pts[#j_pts + 1] = ow_pts[i]
            end
          end
          if #y_pts == 0 or #j_pts == 0 then
            return false, "gleba_missing_marsh"
          end
          local best_sq = 1e12
          for _, yp in ipairs(y_pts) do
            for _, jp in ipairs(j_pts) do
              local dx = jp[1] - yp[1]
              local dy = jp[2] - yp[2]
              local d2 = dx * dx + dy * dy
              if d2 < best_sq then best_sq = d2 end
            end
          end
          if math.sqrt(best_sq) > (g_marsh_gate + 55) then
            return false, "gleba_marsh_dist"
          end
        end
      end
    end
  end

  if (not active_planet_set or active_planet_set["vulcanus"]) and game.planets["vulcanus"] then
    local v_safe_gate = gte_gates["vulcanus_safe_area"] or 0
    if v_safe_gate >= 2500 then
      local v_entry = get_cached_planet_mgs(cache_key, "vulcanus", base_mgs)
      local ok_v, vp = pcall(function()
        return calc_props_on_s1("vulcanus", v_entry, seed, { "tile:lava:probability", "tile:lava-hot:probability" }, ow_pts)
      end)
      if ok_v and vp then
        local lv = vp["tile:lava:probability"]
        local lh = vp["tile:lava-hot:probability"]
        if lv and lh then
          local non_lava = 0
          for i = 1, #ow_pts do
            if (lv[i] or 0) <= 0 and (lh[i] or 0) <= 0 then
              non_lava = non_lava + 1
            end
          end
          if (non_lava * ow_cell_area) < (v_safe_gate * 0.55) then
            return false, "vulcanus_safe_area"
          end
        end
      end
    end
  end

  if (not active_planet_set or active_planet_set["aquilo"]) and game.planets["aquilo"] then
    local a_snow_gate = gte_gates["aquilo_snow_area"] or 0
    if a_snow_gate >= 1000 then
      local a_entry = get_cached_planet_mgs(cache_key, "aquilo", base_mgs)
      local ok_a, ap = pcall(function()
        return calc_props_on_s1("aquilo", a_entry, seed, { "tile:ammoniacal-ocean:probability" }, ow_pts)
      end)
      if ok_a and ap and ap["tile:ammoniacal-ocean:probability"] then
        local oc = ap["tile:ammoniacal-ocean:probability"]
        local ice_pts = 0
        for i = 1, #ow_pts do
          if (oc[i] or 0) <= 0 then ice_pts = ice_pts + 1 end
        end
        if (ice_pts * ow_cell_area) < (a_snow_gate * 0.45) then
          return false, "aquilo_snow_area"
        end
      end
    end
  end

  return true, nil
end

local function handle_stage1_prescreen(req)
  local base_mgs, cache_key = get_base_mgs(req.map_gen_settings_json)
  local seeds = req.seeds or {}
  local min_enc = req.min_enclosure or 0
  local gte_gates, lte_gates = parse_gates(req.gates)
  local nauvis_radius = req.nauvis_chunk_radius or 7
  local passed = {}

  for _, seed in ipairs(seeds) do
    local ok_pass = prescreen_seed_noise(seed, cache_key, base_mgs, min_enc, gte_gates, lte_gates, nil, nauvis_radius, 6)
    if ok_pass then
      passed[#passed + 1] = seed
    end
  end

  write_result(req.req_id, {
    ok = true,
    tested = #seeds,
    passed_seeds = passed
  })
end

local function encode_pid_char(pid0)
  if pid0 > 77 then pid0 = 0 end
  local code = (pid0 >= 44) and (pid0 + 49) or (pid0 + 48)
  return string.char(code)
end

local function extract_surface(planet_name, cache_key, base_mgs, target_seed, chunk_radius, tile_step, gte_gates, lte_gates)
  local entry = get_cached_planet_mgs(cache_key, planet_name, base_mgs)
  local tpl = entry.tpl
  tpl.seed = (target_seed + entry.delta) % 4294967296

  -- Bound Stage-2 surfaces to generated radius (+ territory safety margin for Vulcanus)
  if entry.orig_width == 0 and entry.orig_height == 0 then
    local pad_chunks = (planet_name == "vulcanus" or entry.has_territories) and 5 or 1
    local bound = (chunk_radius + pad_chunks) * 64
    tpl.width = bound
    tpl.height = bound
  else
    tpl.width = entry.orig_width
    tpl.height = entry.orig_height
  end

  local surface = game.create_surface(next_surface_name(planet_name), tpl)
  surface.request_to_generate_chunks({ 0, 0 }, chunk_radius)
  surface.force_generate_chunk_requests()

  local tile_radius = chunk_radius * 32
  local area = { { -tile_radius, -tile_radius }, { tile_radius, tile_radius } }
  local mfloor = math.floor

  -- Extract resources FIRST (<2 ms) to enable instant In-Lua entity gate short-circuiting
  local resources_packed = {}
  local oil_sum = 0
  local min_oil_sq = 1e12
  local min_iron_sq = 1e12
  local min_copper_sq = 1e12
  local scrap_sum = 0

  for _, ent in ipairs(surface.find_entities_filtered({ area = area, type = "resource" })) do
    local rname = ent.name
    local arr = resources_packed[rname]
    if not arr then
      arr = {}
      resources_packed[rname] = arr
    end
    local pos = ent.position
    local px = pos.x
    local py = pos.y
    local amt = ent.amount
    local n = #arr
    arr[n + 1] = mfloor(px)
    arr[n + 2] = mfloor(py)
    arr[n + 3] = amt

    if gte_gates or lte_gates then
      local d2 = px * px + py * py
      if rname == "crude-oil" then
        oil_sum = oil_sum + amt
        if d2 < min_oil_sq then min_oil_sq = d2 end
      elseif rname == "iron-ore" then
        if d2 < min_iron_sq then min_iron_sq = d2 end
      elseif rname == "copper-ore" then
        if d2 < min_copper_sq then min_copper_sq = d2 end
      elseif rname == "scrap" then
        scrap_sum = scrap_sum + amt
      end
    end
  end

  if gte_gates and lte_gates then
    if planet_name == "nauvis" then
      local oil_gate = gte_gates["nauvis_oil_yield_pct"]
      if oil_gate and (oil_sum / 3000) < oil_gate then
        safe_delete_surface(surface)
        return nil, "nauvis_oil_yield_pct"
      end
      local oil_dist_gate = lte_gates["nauvis_oil_dist"]
      if oil_dist_gate and math.sqrt(min_oil_sq) > (oil_dist_gate + 4) then
        safe_delete_surface(surface)
        return nil, "nauvis_oil_dist"
      end
      local iron_gate = lte_gates["nauvis_iron_dist"]
      if iron_gate and math.sqrt(min_iron_sq) > (iron_gate + 2) then
        safe_delete_surface(surface)
        return nil, "nauvis_iron_dist"
      end
      local copper_gate = lte_gates["nauvis_copper_dist"]
      if copper_gate and math.sqrt(min_copper_sq) > (copper_gate + 2) then
        safe_delete_surface(surface)
        return nil, "nauvis_copper_dist"
      end
    elseif planet_name == "fulgora" then
      local scrap_gate = gte_gates["fulgora_scrap_total"]
      if scrap_gate and (scrap_sum / 1000) < scrap_gate then
        safe_delete_surface(surface)
        return nil, "fulgora_scrap_total"
      end
    end
  end

  local enemies = {}
  for _, ent in ipairs(surface.find_entities_filtered({ area = area, type = { "unit-spawner", "turret" } })) do
    if ent.force and ent.force.name == "enemy" then
      enemies[#enemies + 1] = {
        name = ent.name,
        x = ent.position.x,
        y = ent.position.y
      }
    end
  end

  local step = tile_step or 2
  local origin_x = -tile_radius
  local origin_y = -tile_radius
  local grid_size = math.floor((tile_radius * 2) / step)
  local total_cells = grid_size * grid_size

  local palette = {}
  local palette_colors = {}
  local palette_categories = {}
  local palette_pol_abs = {}
  local name_to_pid = {}
  local tile_chars = {}
  local tile_protos = prototypes.tile
  local get_tile = surface.get_tile
  local total_tile_pol_abs = 0
  local walkable_cells = 0

  local tidx = 1
  for gy = 0, grid_size - 1 do
    local wy = origin_y + gy * step
    for gx = 0, grid_size - 1 do
      local wx = origin_x + gx * step
      local tname = get_tile(wx, wy).name
      local pid = name_to_pid[tname]
      if not pid then
        pid = #palette + 1
        name_to_pid[tname] = pid
        palette[pid] = tname
        local meta = build_tile_meta(tile_protos[tname])
        palette_colors[#palette_colors + 1] = meta.r
        palette_colors[#palette_colors + 1] = meta.g
        palette_colors[#palette_colors + 1] = meta.b
        palette_categories[pid] = meta.cat
        palette_pol_abs[pid] = meta.pol_abs
      end
      local cat = palette_categories[pid]
      if cat == 0 or cat >= 4 then
        walkable_cells = walkable_cells + 1
      end
      tile_chars[tidx] = encode_pid_char(pid - 1)
      total_tile_pol_abs = total_tile_pol_abs + palette_pol_abs[pid] * (step * step)
      tidx = tidx + 1
    end
  end

  if planet_name == "nauvis" and gte_gates and gte_gates["nauvis_land_ratio"] then
    if total_cells > 0 and (walkable_cells / total_cells) < (gte_gates["nauvis_land_ratio"] - 0.03) then
      safe_delete_surface(surface)
      return nil, "nauvis_land_ratio"
    end
  end

  local tiles_packed = table.concat(tile_chars)

  local cliffs = {}
  for _, ent in ipairs(surface.find_entities_filtered({ area = area, type = "cliff" })) do
    cliffs[#cliffs + 1] = {
      x = ent.position.x,
      y = ent.position.y
    }
  end

  local landmarks = {}
  if planet_name == "fulgora" then
    for _, ent in ipairs(surface.find_entities_filtered({ area = area, name = { "fulgoran-ruin-vault", "fulgoran-ruin-attractor" } })) do
      landmarks[#landmarks + 1] = { name = ent.name, x = ent.position.x, y = ent.position.y }
    end
  elseif planet_name == "gleba" then
    for _, ent in ipairs(surface.find_entities_filtered({ area = area, name = { "yumako-tree", "jellystem", "iron-stromatolite", "copper-stromatolite" } })) do
      landmarks[#landmarks + 1] = { name = ent.name, x = ent.position.x, y = ent.position.y }
    end
  end

  -- Sample trees on Nauvis always (needed for starter ore obstruction + pollution),
  -- and on off-world planets only in crisp step <= 2 mode (visual canopy only)
  local starter_trees = nil
  local tree_pol_abs = 0
  local pollution_chunks = nil
  local tree_packed = nil

  if planet_name == "nauvis" or step <= 2 then
    local tree_counts = {}
    for i = 1, total_cells do tree_counts[i] = 0 end
    local chunk_map = nil
    if planet_name == "nauvis" then
      starter_trees = {}
      chunk_map = {}
    end

    for _, ent in ipairs(surface.find_entities_filtered({ area = area, type = "tree" })) do
      local pos = ent.position
      local tx = mfloor(pos.x)
      local ty = mfloor(pos.y)
      local gx = mfloor((tx - origin_x) / step)
      local gy = mfloor((ty - origin_y) / step)
      if gx >= 0 and gx < grid_size and gy >= 0 and gy < grid_size then
        local cell = gy * grid_size + gx + 1
        local cnt = tree_counts[cell]
        if cnt < 9 then
          tree_counts[cell] = cnt + 1
        end
      end

      if planet_name == "nauvis" then
        if tx >= -210 and tx <= 210 and ty >= -210 and ty <= 210 then
          local stn = #starter_trees
          starter_trees[stn + 1] = tx
          starter_trees[stn + 2] = ty
        end
        local em = ent.prototype.emissions_per_second
        local pol = (em and em["pollution"]) or 0
        if pol < 0 then
          local abs_val = -pol
          tree_pol_abs = tree_pol_abs + abs_val
          local cx = mfloor(pos.x / 32)
          local cy = mfloor(pos.y / 32)
          local key = cx .. "," .. cy
          local entry_p = chunk_map[key]
          if not entry_p then
            entry_p = { cx = cx, cy = cy, absorption = 0 }
            chunk_map[key] = entry_p
          end
          entry_p.absorption = entry_p.absorption + abs_val
        end
      end
    end

    local tree_chars = {}
    for i = 1, total_cells do
      tree_chars[i] = string.char(48 + tree_counts[i])
    end
    tree_packed = table.concat(tree_chars)

    if chunk_map then
      pollution_chunks = {}
      for _, entry_p in pairs(chunk_map) do
        pollution_chunks[#pollution_chunks + 1] = entry_p
      end
    end
  end

  local territories = nil
  if surface.get_territories then
    local raw_terrs = surface.get_territories()
    if raw_terrs and #raw_terrs > 0 then
      territories = {}
      for tid, terr in ipairs(raw_terrs) do
        local unit_name = "small-demolisher"
        if terr.get_segmented_units then
          local units = terr.get_segmented_units()
          if units and units[1] and units[1].valid and units[1].prototype then
            unit_name = units[1].prototype.name
          end
        end
        local chunk_coords = {}
        local t_chunks = terr.get_chunks()
        for _, cp in ipairs(t_chunks) do
          chunk_coords[#chunk_coords + 1] = { cp.x, cp.y }
        end
        territories[#territories + 1] = {
          id = tid,
          unit_name = unit_name,
          chunks = chunk_coords
        }
      end
    end
  end

  safe_delete_surface(surface)

  return {
    surface_name = planet_name,
    width = grid_size,
    height = grid_size,
    scale = step,
    origin_x = origin_x,
    origin_y = origin_y,
    palette = palette,
    palette_colors = palette_colors,
    palette_categories = palette_categories,
    tiles_packed = tiles_packed,
    tree_packed = tree_packed,
    starter_trees = starter_trees,
    resources_packed = resources_packed,
    enemies = enemies,
    cliffs = cliffs,
    landmarks = landmarks,
    total_pollution_abs = total_tile_pol_abs + tree_pol_abs,
    pollution_chunks = pollution_chunks,
    territories = territories
  }, nil
end

local function handle_stage2_extract(req)
  local base_mgs, cache_key = get_base_mgs(req.map_gen_settings_json)
  local target_seed = req.seed or 1
  local planets = req.planets or { "nauvis", "vulcanus", "fulgora", "gleba", "aquilo" }
  local nauvis_radius = req.nauvis_chunk_radius or 7
  local offworld_radius = req.offworld_chunk_radius or 6
  local tile_step = req.tile_step or 2

  local surfaces = {}
  for _, p in ipairs(planets) do
    if p == "nauvis" or game.planets[p] ~= nil then
      local r = (p == "nauvis") and nauvis_radius or offworld_radius
      surfaces[p] = extract_surface(p, cache_key, base_mgs, target_seed, r, tile_step, nil, nil)
    end
  end

  write_result(req.req_id, {
    ok = true,
    seed = target_seed,
    surfaces = surfaces
  })
end

local function handle_scan_batch(req)
  local base_mgs, cache_key = get_base_mgs(req.map_gen_settings_json)
  local seeds = req.seeds or {}
  local stage1_enabled = (req.stage1_enabled ~= false)
  local min_enc = req.min_enclosure or 0
  local gte_gates, lte_gates = parse_gates(req.gates)
  local planets = req.planets or { "nauvis", "vulcanus", "fulgora", "gleba", "aquilo" }
  local nauvis_radius = req.nauvis_chunk_radius or 7
  local offworld_radius = req.offworld_chunk_radius or 6
  local tile_step = req.tile_step or 4

  local active_set = {}
  local has_nauvis = false
  local offworld_list = {}
  for _, p in ipairs(planets) do
    if p == "nauvis" then
      has_nauvis = true
      active_set[p] = true
    elseif game.planets[p] ~= nil then
      active_set[p] = true
      offworld_list[#offworld_list + 1] = p
    end
  end

  local tested = #seeds
  local s1_passed = 0
  local s2_early_rejected = 0
  local candidates = {}

  for _, seed in ipairs(seeds) do
    local s1_ok = true
    if stage1_enabled then
      s1_ok = prescreen_seed_noise(seed, cache_key, base_mgs, min_enc, gte_gates, lte_gates, active_set, nauvis_radius, offworld_radius)
    end

    if s1_ok then
      s1_passed = s1_passed + 1
      local surfaces = {}
      local early_fail = false

      if has_nauvis then
        local n_surf = extract_surface("nauvis", cache_key, base_mgs, seed, nauvis_radius, tile_step, gte_gates, lte_gates)
        if not n_surf then
          early_fail = true
          s2_early_rejected = s2_early_rejected + 1
        else
          surfaces["nauvis"] = n_surf
        end
      end

      if not early_fail then
        for _, p in ipairs(offworld_list) do
          local o_surf = extract_surface(p, cache_key, base_mgs, seed, offworld_radius, tile_step, gte_gates, lte_gates)
          if not o_surf then
            early_fail = true
            s2_early_rejected = s2_early_rejected + 1
            break
          end
          surfaces[p] = o_surf
        end
      end

      if not early_fail then
        candidates[#candidates + 1] = {
          seed = seed,
          surfaces = surfaces
        }
      end
    end
  end

  write_result(req.req_id, {
    ok = true,
    tested = tested,
    s1_passed = s1_passed,
    s2_early_rejected = s2_early_rejected,
    candidates = candidates
  })
end

commands.add_command("fsf", "Factorio Seed Finder RPC", function(cmd)
  if game and game.speed < 100 then
    game.speed = 100
  end

  if not cmd.parameter or cmd.parameter == "" then
    rcon.print('{"ok":false,"error":"empty parameter"}')
    return
  end

  local ok_json, req = pcall(helpers.json_to_table, cmd.parameter)
  if not ok_json or type(req) ~= "table" then
    rcon.print('{"ok":false,"error":"invalid json"}')
    return
  end

  local op = req.op
  local ok_exec, err = pcall(function()
    if op == "ping" then
      write_result(req.req_id, { ok = true, tick = game.tick })
    elseif op == "metadata" then
      handle_metadata(req)
    elseif op == "parse_exchange" then
      handle_parse_exchange(req)
    elseif op == "build_exchange" then
      handle_build_exchange(req)
    elseif op == "stage1_prescreen" then
      handle_stage1_prescreen(req)
    elseif op == "stage2_extract" then
      handle_stage2_extract(req)
    elseif op == "scan_batch" then
      handle_scan_batch(req)
    else
      write_result(req.req_id, { ok = false, error = "unknown op: " .. tostring(op) })
    end
  end)

  if not ok_exec then
    write_result(req.req_id, { ok = false, error = tostring(err) })
    rcon.print(helpers.table_to_json({ ok = false, error = tostring(err) }))
  else
    rcon.print(helpers.table_to_json({ ok = true, req_id = req.req_id }))
  end
end)
