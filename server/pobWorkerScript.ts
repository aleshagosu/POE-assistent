/**
 * Persistent LuaJIT JSON-RPC worker that hosts Path of Building Community Fork's
 * official HeadlessWrapper.lua calculation engine.
 *
 * Embedded as a TypeScript string so esbuild bundles it cleanly into dist-electron/server.mjs
 * without needing external asset copies inside Electron ASAR archives.
 */
export const POB_WORKER_LUA_SCRIPT = `-- ExileForge Persistent Path of Building Calculation Worker (JSON-RPC over stdio)
-- Redirects noisy PoB console prints to stderr so stdout carries strictly JSON-RPC lines.

local real_stdout = io.stdout
local real_stderr = io.stderr

local function emit_json(line)
	real_stdout:write(line)
	real_stdout:write("\\n")
	real_stdout:flush()
end

-- Redirect print() to stderr before loading HeadlessWrapper.lua
_G.print = function(...)
	local parts = {}
	local n = select("#", ...)
	for i = 1, n do
		parts[i] = tostring(select(i, ...))
	end
	real_stderr:write(table.concat(parts, "\\t") .. "\\n")
	real_stderr:flush()
end

-- Pure-Lua UTF-8 compatibility shim if native lua-utf8 C module is not installed
local function create_utf8_fallback()
	local utf8 = {}
	local function char_size(byte)
		if not byte then return 0
		elseif byte < 128 then return 1
		elseif byte < 224 then return 2
		elseif byte < 240 then return 3
		else return 4 end
	end

	function utf8.next(s, i, step)
		if type(s) ~= "string" then return nil end
		local len = #s
		i = i or 1
		step = step or 1
		if i < 0 then i = len + i + 1 end
		if step == 0 then return i end
		if step > 0 then
			for _ = 1, step do
				if i > len then return nil end
				local sz = char_size(string.byte(s, i))
				if sz == 0 then return nil end
				i = i + sz
			end
			if i > len + 1 then return nil end
			return i
		else
			for _ = 1, -step do
				if i <= 1 then return nil end
				i = i - 1
				while i > 1 do
					local b = string.byte(s, i)
					if not b or b < 128 or b >= 192 then break end
					i = i - 1
				end
			end
			return i
		end
	end

	function utf8.len(s, i, j)
		if type(s) ~= "string" then return 0 end
		i = i or 1
		j = j or #s
		local count = 0
		local pos = i
		while pos <= j do
			local sz = char_size(string.byte(s, pos))
			if sz == 0 then break end
			pos = pos + sz
			count = count + 1
		end
		return count
	end

	return setmetatable(utf8, { __index = string })
end

local orig_require = require
function require(name)
	if name == "lcurl.safe" then
		return nil
	end
	if name == "lua-utf8" then
		local ok, mod = pcall(orig_require, name)
		if ok and mod then
			return mod
		end
		return create_utf8_fallback()
	end
	-- Guard non-essential GUI trade helper if upstream PoB master has a syntax issue
	if name == "Classes.CompareBuySimilar" then
		local ok, mod = pcall(orig_require, name)
		if ok and mod then
			return mod
		end
		return {}
	end
	return orig_require(name)
end

local dkjson = require("dkjson")

local function safe_num(v, fallback)
	local n = tonumber(v)
	if not n or n ~= n or n == math.huge or n == -math.huge then
		return fallback or 0
	end
	return n
end

local function is_infinite(v)
	local n = tonumber(v)
	return n == math.huge or n == -math.huge
end

local function extract_stats(output)
	if type(output) ~= "table" then
		return {}
	end
	local minion = type(output.Minion) == "table" and output.Minion or nil

	local fullDps = safe_num(output.FullDPS, 0)
	local combinedDps = safe_num(output.CombinedDPS, 0)
	local totalDps = safe_num(output.TotalDPS, 0)
	local dotDps = safe_num(output.TotalDotDPS, 0)
	local minionCombined = minion and safe_num(minion.CombinedDPS, 0) or 0
	local minionTotal = minion and safe_num(minion.TotalDPS, 0) or 0

	local effectiveDps = fullDps
	if effectiveDps <= 0 then effectiveDps = combinedDps end
	if effectiveDps <= 0 then effectiveDps = totalDps end
	if effectiveDps <= 0 then effectiveDps = dotDps end
	if effectiveDps <= 0 then effectiveDps = minionCombined end
	if effectiveDps <= 0 then effectiveDps = minionTotal end

	local chaosMaxInf = is_infinite(output.ChaosMaximumHitTaken)
	local life = safe_num(output.Life, 0)
	local chaosRes = safe_num(output.ChaosResist, 0)
	local isCI = (math.floor(life + 0.5) == 1) or chaosRes >= 100 or chaosMaxInf

	local critMultRaw = safe_num(output.CritMultiplier, 0)
	local critMultPct = critMultRaw > 20 and critMultRaw or (critMultRaw * 100)

	return {
		combinedDps = effectiveDps,
		totalDps = totalDps > 0 and totalDps or minionTotal,
		fullDps = fullDps,
		dotDps = dotDps,
		igniteDps = safe_num(output.IgniteDPS, 0),
		poisonDps = safe_num(output.PoisonDPS, 0),
		bleedDps = safe_num(output.BleedDPS, 0),
		averageDamage = safe_num(output.AverageDamage, 0),
		attackCastRate = safe_num(output.Speed, 0),
		critChance = safe_num(output.CritChance, 0),
		critMultiplier = critMultPct,
		hitChance = safe_num(output.HitChance, 0),
		life = life,
		lifeUnreserved = safe_num(output.LifeUnreserved, life),
		lifeRegen = safe_num(output.LifeRegenRecovery, safe_num(output.LifeRegen, 0)),
		energyShield = safe_num(output.EnergyShield, 0),
		mana = safe_num(output.Mana, 0),
		manaUnreserved = safe_num(output.ManaUnreserved, 0),
		manaRegen = safe_num(output.ManaRegenRecovery, safe_num(output.ManaRegen, 0)),
		ward = safe_num(output.Ward, 0),
		totalEhp = safe_num(output.TotalEHP, 0),
		physMaxHit = safe_num(output.PhysicalMaximumHitTaken, 0),
		fireMaxHit = safe_num(output.FireMaximumHitTaken, 0),
		coldMaxHit = safe_num(output.ColdMaximumHitTaken, 0),
		lightningMaxHit = safe_num(output.LightningMaximumHitTaken, 0),
		chaosMaxHit = isCI and 0 or safe_num(output.ChaosMaximumHitTaken, 0),
		armour = safe_num(output.Armour, 0),
		evasion = safe_num(output.Evasion, 0),
		physDamageReduction = safe_num(output.PhysicalDamageReduction, 0),
		evadeChance = safe_num(output.MeleeEvadeChance, safe_num(output.EvadeChance, 0)),
		blockChance = safe_num(output.EffectiveBlockChance, safe_num(output.BlockChance, 0)),
		spellBlockChance = safe_num(output.EffectiveSpellBlockChance, safe_num(output.SpellBlockChance, 0)),
		spellSuppression = safe_num(output.EffectiveSpellSuppressionChance, safe_num(output.SpellSuppressionChance, 0)),
		fireRes = safe_num(output.FireResist, 0),
		fireResOvercap = safe_num(output.FireResistOverCap, 0),
		coldRes = safe_num(output.ColdResist, 0),
		coldResOvercap = safe_num(output.ColdResistOverCap, 0),
		lightningRes = safe_num(output.LightningResist, 0),
		lightningResOvercap = safe_num(output.LightningResistOverCap, 0),
		chaosRes = isCI and 100 or chaosRes,
		str = safe_num(output.Str, 0),
		dex = safe_num(output.Dex, 0),
		int = safe_num(output.Int, 0),
		movementSpeedMod = safe_num(output.EffectiveMovementSpeedMod, 1),
		isChaosInoculation = isCI,
		reqStr = safe_num(output.ReqStr, 0),
		reqDex = safe_num(output.ReqDex, 0),
		reqInt = safe_num(output.ReqInt, 0),
	}
end

local t_boot = os.clock()
local boot_ok, boot_err = pcall(function()
	dofile("HeadlessWrapper.lua")
end)

if not boot_ok then
	emit_json(dkjson.encode({
		event = "boot_error",
		error = tostring(boot_err),
	}))
	os.exit(1)
end

if __mainObject__ and __mainObject__.promptMsg then
	emit_json(dkjson.encode({
		event = "boot_error",
		error = tostring(__mainObject__.promptMsg),
	}))
	os.exit(1)
end

local pob_version = tostring((launch and launch.versionNumber) or "unknown")
local latest_tree_version = tostring((latestTreeVersion and latestTreeVersion:gsub("_", ".")) or "3.30")

emit_json(dkjson.encode({
	event = "ready",
	pobVersion = pob_version,
	treeVersion = latest_tree_version,
	bootMs = math.floor((os.clock() - t_boot) * 1000),
}))

local cached_build_hash = nil
local cached_calc_func = nil
local cached_calc_base = nil

local function ensure_build_loaded(xml, build_hash, build_name)
	if cached_build_hash == build_hash and build and build.calcsTab and build.calcsTab.mainOutput then
		return
	end
	loadBuildFromXML(xml, build_name or "ExileForge")
	-- Run a second frame to guarantee all deferred calcs & tree paths settle
	if build and build.buildFlag then
		runCallback("OnFrame")
	end
	cached_build_hash = build_hash
	cached_calc_func, cached_calc_base = build.calcsTab:GetMiscCalculator()
end

local function normalize_slot_name(slot_name)
	if not slot_name or slot_name == "" then return "Ring 1" end
	if build and build.itemsTab and build.itemsTab.slots and build.itemsTab.slots[slot_name] then
		return slot_name
	end
	-- Map generic "Jewel" to the first occupied or available tree jewel socket
	if slot_name == "Jewel" or slot_name:lower():find("jewel") or slot_name:lower():find("джевел") then
		if build and build.itemsTab and build.itemsTab.slots then
			for sName, sObj in pairs(build.itemsTab.slots) do
				if sName:match("^Jewel %d+$") and sObj.selItemId and sObj.selItemId > 0 then
					return sName
				end
			end
			for sName, _ in pairs(build.itemsTab.slots) do
				if sName:match("^Jewel %d+$") then
					return sName
				end
			end
		end
	end
	return slot_name
end

local function create_pob_item(raw_text)
	-- Normalize CRLF for PoB Item parser
	local cleaned = tostring(raw_text or ""):gsub("\\r\\n", "\\n"):gsub("\\r", "\\n")
	local item = new("Item"):Item(cleaned)
	return item
end

local function handle_request(req)
	local method = req.method
	local params = req.params or {}

	if method == "ping" then
		return {
			ok = true,
			pobVersion = pob_version,
			treeVersion = latest_tree_version,
			cachedBuildHash = cached_build_hash,
		}
	end

	if method == "load_build" then
		ensure_build_loaded(params.xml, params.buildHash, params.name)
		local out = build.calcsTab.mainOutput
		local mainSkill = ""
		if build.calcsTab.mainEnv and build.calcsTab.mainEnv.player and build.calcsTab.mainEnv.player.mainSkill then
			local ms = build.calcsTab.mainEnv.player.mainSkill
			mainSkill = tostring((ms.activeEffect and ms.activeEffect.grantedEffect and ms.activeEffect.grantedEffect.name) or "")
		end
		return {
			ok = true,
			pobVersion = pob_version,
			stats = extract_stats(out),
			mainSkillName = mainSkill,
		}
	end

	if method == "simulate_item" then
		ensure_build_loaded(params.xml, params.buildHash, params.name)
		local slotName = normalize_slot_name(params.slot)
		local calcFunc = cached_calc_func
		local calcBase = cached_calc_base
		if not calcFunc or not calcBase then
			calcFunc, calcBase = build.calcsTab:GetMiscCalculator()
			cached_calc_func, cached_calc_base = calcFunc, calcBase
		end

		local item = create_pob_item(params.itemText)
		if not item or not item.baseName then
			return {
				ok = false,
				error = "Path of Building не смог распознать базу предмета из текста.",
			}
		end

		local afterOut = calcFunc({ repSlotName = slotName, repItem = item })
		local beforeStats = extract_stats(calcBase)
		local afterStats = extract_stats(afterOut)

		local exportedXml = nil
		if params.includeExportXml then
			-- Temporarily equip item to generate clean updated XML, then invalidate cache so next call reloads clean build
			local slotObj = build.itemsTab.slots[slotName]
			if slotObj then
				build.itemsTab:CreateDisplayItemFromRaw(params.itemText, true)
				if build.itemsTab.displayItem then
					local addedItem = build.itemsTab.displayItem
					build.itemsTab:AddItem(addedItem, true)
					slotObj:SetSelItemId(addedItem.id)
					build.buildFlag = true
					runCallback("OnFrame")
					exportedXml = build:SaveDB("exileforge")
					-- Mark cache dirty so baseline stays pristine for future queries
					cached_build_hash = nil
					cached_calc_func = nil
					cached_calc_base = nil
				end
			end
		end

		return {
			ok = true,
			pobVersion = pob_version,
			slotUsed = slotName,
			itemName = tostring(item.title or item.name or item.baseName or ""),
			itemBase = tostring(item.baseName or ""),
			before = beforeStats,
			after = afterStats,
			exportedXml = exportedXml,
		}
	end

	if method == "simulate_items_batch" then
		ensure_build_loaded(params.xml, params.buildHash, params.name)
		local slotName = normalize_slot_name(params.slot)
		local calcFunc = cached_calc_func
		local calcBase = cached_calc_base
		if not calcFunc or not calcBase then
			calcFunc, calcBase = build.calcsTab:GetMiscCalculator()
			cached_calc_func, cached_calc_base = calcFunc, calcBase
		end

		local beforeStats = extract_stats(calcBase)
		local results = {}
		local items = params.items or {}
		for _, entry in ipairs(items) do
			local okItem, resOrErr = pcall(function()
				local item = create_pob_item(entry.itemText)
				if not item or not item.baseName then
					return { ok = false, error = "Unrecognized item base" }
				end
				local afterOut = calcFunc({ repSlotName = slotName, repItem = item })
				return {
					ok = true,
					slotUsed = slotName,
					before = beforeStats,
					after = extract_stats(afterOut),
				}
			end)
			if okItem then
				results[tostring(entry.id)] = resOrErr
			else
				results[tostring(entry.id)] = { ok = false, error = tostring(resOrErr) }
			end
		end

		return {
			ok = true,
			pobVersion = pob_version,
			slotUsed = slotName,
			before = beforeStats,
			results = results,
		}
	end

	if method == "simulate_node" then
		ensure_build_loaded(params.xml, params.buildHash, params.name)
		local nodeIdNum = tonumber(params.nodeId)
		local node = build.spec and build.spec.nodes and build.spec.nodes[nodeIdNum]
		if not node then
			return {
				ok = false,
				error = "Нод #" .. tostring(params.nodeId) .. " не найден в дереве этого билда.",
			}
		end

		local calcFunc = cached_calc_func
		local calcBase = cached_calc_base
		if not calcFunc or not calcBase then
			calcFunc, calcBase = build.calcsTab:GetMiscCalculator()
			cached_calc_func, cached_calc_base = calcFunc, calcBase
		end

		local beforeStats = extract_stats(calcBase)
		local isAlloc = (node.alloc == true)
		local nodeOut
		local pathOut = nil
		local pathLen = 1

		if isAlloc then
			nodeOut = calcFunc({ removeNodes = { [node] = true } })
			if node.depends and #node.depends > 1 then
				pathLen = #node.depends
				local depMap = {}
				for _, dn in pairs(node.depends) do
					depMap[dn] = true
				end
				pathOut = calcFunc({ removeNodes = depMap })
			end
		else
			nodeOut = calcFunc({ addNodes = { [node] = true } })
			if node.path and #node.path > 1 then
				pathLen = #node.path
				local pathMap = {}
				for _, pn in pairs(node.path) do
					pathMap[pn] = true
				end
				pathOut = calcFunc({ addNodes = pathMap })
			end
		end

		return {
			ok = true,
			pobVersion = pob_version,
			nodeId = tostring(node.id),
			nodeName = tostring(node.dn or ""),
			wasAllocated = isAlloc,
			pathLength = pathLen,
			before = beforeStats,
			after = extract_stats(nodeOut),
			pathAfter = pathOut and extract_stats(pathOut) or nil,
		}
	end

	return {
		ok = false,
		error = "Unknown RPC method: " .. tostring(method),
	}
end

-- Main JSON-RPC loop
while true do
	local line = io.read("*l")
	if not line then
		break
	end
	if line ~= "" then
		local req, _, dec_err = dkjson.decode(line)
		if type(req) ~= "table" then
			emit_json(dkjson.encode({
				id = nil,
				ok = false,
				error = "Invalid JSON request: " .. tostring(dec_err),
			}))
		else
			local t0 = os.clock()
			local ok, result = pcall(handle_request, req)
			local elapsed_ms = math.floor((os.clock() - t0) * 1000)
			if ok and type(result) == "table" then
				result.id = req.id
				result.elapsedMs = elapsed_ms
				emit_json(dkjson.encode(result))
			else
				emit_json(dkjson.encode({
					id = req.id,
					ok = false,
					elapsedMs = elapsed_ms,
					error = tostring(result),
				}))
			end
		end
	end
end
`;
