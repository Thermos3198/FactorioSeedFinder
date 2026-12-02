-- Factorio 2.1.26 Persistent Seed Probe Scenario
-- Communicates via RCON command /fsf <json> and writes structured JSON to script-output/probe-result.json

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
  -- Factorio LuaStruct userdata: copy known MapGenSettings fields explicitly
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

local PLANET_SEED_DELTAS = nil

local function get_planet_seed_delta(planet_name)
  if planet_name == "nauvis" then return 0 end
  if not PLANET_SEED_DELTAS then
    PLANET_SEED_DELTAS = { nauvis = 0 }
    local base_seed = game.default_map_gen_settings.seed
    for name, pl in pairs(game.planets) do
      if name ~= "nauvis" then
        local had_surface = (pl.surface ~= nil)
        local surf = pl.surface or pl.create_surface()
        local p_seed = surf.map_gen_settings.seed
        PLANET_SEED_DELTAS[name] = (p_seed - base_seed) % 4294967296
        if not had_surface then
          safe_delete_surface(surf)
        end
      end
    end
  end
  return PLANET_SEED_DELTAS[planet_name] or 0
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

local function build_tile_meta(tile_proto)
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

  local name = tile_proto.name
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

  return { r = r, g = g, b = b, cat = cat, pol_abs = pol_abs }
end

local function handle_metadata(req)
  local planets = {}
  for name, planet in pairs(game.planets) do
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
  -- Generate two calibration exchange strings so Node can locate the exact seed uint32 offset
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

-- Build reusable sparse inner + perimeter polar points for Stage 1A native C++ noise probing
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
    STAGE1_POINTS[#STAGE1_POINTS + 1] = { cos_a * 140, sin_a * 140 }
    STAGE1_POINTS[#STAGE1_POINTS + 1] = { cos_a * 210, sin_a * 210 }
  end
end

local function handle_stage1_prescreen(req)
  local base_mgs = req.map_gen_settings_json and helpers.json_to_table(req.map_gen_settings_json) or mgs_to_table(game.default_map_gen_settings)
  local seeds = req.seeds or {}
  local min_enc = req.min_enclosure or 0
  local passed = {}

  for _, seed in ipairs(seeds) do
    local mgs = merge_planet_mgs("nauvis", base_mgs, seed, true)
    local s = game.create_surface(next_surface_name("s1"), mgs)
    local props = s.calculate_tile_properties({ "elevation" }, STAGE1_POINTS)
    local elev = props["elevation"]
    safe_delete_surface(s)

    if elev then
      local inner_land = 0
      for i = 1, STAGE1_INNER_COUNT do
        if (elev[i] or 0) > 0 then
          inner_land = inner_land + 1
        end
      end

      local blocked_angles = 0
      local idx = STAGE1_INNER_COUNT + 1
      for _ = 1, STAGE1_RING_ANGLES do
        local e1 = elev[idx] or 0
        local e2 = elev[idx + 1] or 0
        idx = idx + 2
        if e1 <= 0 or e2 <= 0 then
          blocked_angles = blocked_angles + 1
        end
      end

      local inner_ratio = inner_land / STAGE1_INNER_COUNT
      local ring_enc = blocked_angles / STAGE1_RING_ANGLES
      if inner_ratio >= 0.15 and ring_enc >= min_enc then
        passed[#passed + 1] = seed
      end
    else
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

local function extract_surface(planet_name, base_mgs, target_seed, chunk_radius)
  local mgs = merge_planet_mgs(planet_name, base_mgs, target_seed, true)
  local surface = game.create_surface(next_surface_name(planet_name), mgs)

  surface.request_to_generate_chunks({ 0, 0 }, chunk_radius)
  surface.force_generate_chunk_requests()

  local tile_radius = chunk_radius * 32
  local step = 2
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
      tile_chars[tidx] = encode_pid_char(pid - 1)
      total_tile_pol_abs = total_tile_pol_abs + palette_pol_abs[pid] * (step * step)
      tidx = tidx + 1
    end
  end
  local tiles_packed = table.concat(tile_chars)

  local area = { { -tile_radius, -tile_radius }, { tile_radius, tile_radius } }

  local resources_packed = {}
  local mfloor = math.floor
  for _, ent in ipairs(surface.find_entities_filtered({ area = area, type = "resource" })) do
    local rname = ent.name
    local arr = resources_packed[rname]
    if not arr then
      arr = {}
      resources_packed[rname] = arr
    end
    local pos = ent.position
    local n = #arr
    arr[n + 1] = mfloor(pos.x)
    arr[n + 2] = mfloor(pos.y)
    arr[n + 3] = ent.amount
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

  -- Sample trees on all surfaces for canopy rendering, plus exact starter tree coords & pollution on Nauvis
  local tree_counts = {}
  for i = 1, total_cells do tree_counts[i] = 0 end
  local starter_trees = nil
  local tree_pol_abs = 0
  local pollution_chunks = nil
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
        local entry = chunk_map[key]
        if not entry then
          entry = { cx = cx, cy = cy, absorption = 0 }
          chunk_map[key] = entry
        end
        entry.absorption = entry.absorption + abs_val
      end
    end
  end

  local tree_chars = {}
  for i = 1, total_cells do
    tree_chars[i] = string.char(48 + tree_counts[i])
  end
  local tree_packed = table.concat(tree_chars)

  if chunk_map then
    pollution_chunks = {}
    for _, entry in pairs(chunk_map) do
      pollution_chunks[#pollution_chunks + 1] = entry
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
  }
end

local function handle_stage2_extract(req)
  local base_mgs = req.map_gen_settings_json and helpers.json_to_table(req.map_gen_settings_json) or mgs_to_table(game.default_map_gen_settings)
  local target_seed = req.seed or 1
  local planets = req.planets or { "nauvis", "vulcanus", "fulgora", "gleba", "aquilo" }
  local nauvis_radius = req.nauvis_chunk_radius or 8
  local offworld_radius = req.offworld_chunk_radius or 7

  local surfaces = {}
  for _, p in ipairs(planets) do
    if p == "nauvis" or game.planets[p] ~= nil then
      local r = (p == "nauvis") and nauvis_radius or offworld_radius
      surfaces[p] = extract_surface(p, base_mgs, target_seed, r)
    end
  end

  write_result(req.req_id, {
    ok = true,
    seed = target_seed,
    surfaces = surfaces
  })
end

commands.add_command("fsf", "Factorio Seed Finder RPC", function(cmd)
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
