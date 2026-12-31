-- The Cleanup window. The Cleanup run owns every row and tick. This block owns the cursor and the open confirm step.

local ui = tern.ui

local CLEANUP = tern.plugin.dir .. "/../../skills/vstack-clean/scripts/cleanup-run.ts"
local SHELL = if tern.runtime.os == "macos" then "/bin/zsh" else (tern.getenv("SHELL") or "/bin/sh")

-- The lists in tab order.
local LISTS = {
	{ id = "old-file", label = "Old files" },
	{ id = "deleted", label = "Deleted" },
	{ id = "kept", label = "Kept" },
}

local RESULTS = {
	{ state = "failed", label = "Failed", tone = "error", note = "It could not be deleted, so it stayed" },
	{ state = "unknown", label = "Unknown", tone = "warning", note = "Some or all of it can be gone. A new cleanup lists what is left" },
	{ state = "partial", label = "Partly deleted", tone = "warning", note = "Some of it could not be deleted" },
	{ state = "skipped", label = "Skipped", tone = "warning", note = "Changed after you ticked it, so it stayed" },
	{ state = "deleted", label = "Deleted", tone = "success" },
}

local function human(bytes)
	local units = { "B", "KB", "MB", "GB", "TB" }
	local size, unit = bytes, 1
	while size >= 1024 and unit < #units do
		size /= 1024
		unit += 1
	end
	return string.format(if unit > 1 and size < 9.95 then "%.1f %s" else "%.0f %s", size, units[unit])
end

local function plural(n, one)
	return string.format("%d %s%s", n, one, if n == 1 then "" else "s")
end

local function age_text(seconds)
	return if seconds < 86400 then string.format("%d h", seconds // 3600) else string.format("%d d", seconds // 86400)
end

local function limit_text(age)
	local n, unit = string.match(age, "^(%d+)([hdw]?)$")
	return plural(tonumber(n), if unit == "h" then "hour" elseif unit == "w" then "week" else "day") .. " or older"
end

local function since_text(started)
	local seconds = math.max(0, os.time() - started)
	return "Started " .. (if seconds < 60 then seconds .. " s" else seconds // 60 .. " min") .. " ago"
end

-- A project's Scratch folder is its name and six hex digits. The row's tooltip shows the whole name.
local function project_name(item)
	return (string.gsub(item.project, "%-%x%x%x%x%x%x$", ""))
end

local function row(children, props)
	return ui.node("row", props, children)
end

-- What the view says, sorted for drawing.
local function digest(view)
	local d = { open = {}, ticked = {}, open_size = 0, by_state = {}, freed = 0, kept = 0, batch = {}, batch_size = 0, batch_done = 0 }
	for _, result in RESULTS do
		d.by_state[result.state] = {}
	end
	for _, item in view.rows do
		if item.state == "open" then
			table.insert(d.open, item)
			d.open_size += item.size
			if item.ticked then
				table.insert(d.ticked, item)
			end
		elseif d.by_state[item.state] then
			table.insert(d.by_state[item.state], item)
			d.freed += item.freed or 0
		end
		if item.batch and item.batch == view.batch then
			d.batch_size += 1
			if d.by_state[item.state] then
				d.batch_done += 1
				d.batch[item.state] = (d.batch[item.state] or 0) + 1
			end
		end
	end
	for _, group in view.kept do
		d.kept += group.count
	end
	return d
end

local function phase(state)
	local view, d = state.view, state.digest
	if state.error then
		return "stopped"
	elseif view == nil then
		return "scanning"
	elseif view.ended then
		return "ended"
	end
	local scan = view.scans["old-file"]
	if scan.state == "running" then
		return "scanning"
	elseif view.deleting then
		return "deleting"
	elseif scan.state == "failed" then
		return "failed"
	elseif view.batch > 0 and (state.list == "deleted" or #d.open == 0) then
		return "result"
	end
	return if #d.open > 0 then "waiting" else "done"
end

local function result_text(d)
	local parts = { (d.batch.deleted or 0) .. " deleted" }
	for _, part in { { "skipped", "skipped" }, { "partial", "partly deleted" }, { "failed", "failed" }, { "unknown", "unknown" } } do
		if d.batch[part[1]] then
			table.insert(parts, d.batch[part[1]] .. " " .. part[2])
		end
	end
	return table.concat(parts, ", ")
end

local function headline(state, now)
	if now == "scanning" then
		return "Scanning", "accent"
	elseif now == "deleting" then
		return "Deleting", "accent"
	elseif now == "waiting" then
		return "Waiting for you", "warning"
	elseif now == "failed" then
		return "Scan failed", "error"
	elseif now == "stopped" then
		return "Stopped", "error"
	elseif now == "ended" then
		return "omp session ended", "error"
	elseif now == "result" then
		local d = state.digest
		return result_text(d), if d.batch.failed or d.batch.partial or d.batch.unknown then "warning" else "success"
	end
	return "Done", "success"
end

-- The tab dot. Tern shows working, blocked, done, and error in their own colors.
local function report_status(state)
	local now = phase(state)
	local status, opts
	if now == "scanning" or now == "deleting" then
		status, opts = "working", { msg = headline(state, now) }
	elseif now == "waiting" then
		status, opts = "blocked", { msg = plural(#state.digest.open, "old file row") .. " to decide", kind = "question" }
	elseif now == "failed" or now == "stopped" or now == "ended" then
		status, opts = "error", { msg = headline(state, now) }
	else
		status, opts = "done", { msg = headline(state, now) }
	end
	local key = status .. opts.msg
	if state.status ~= key then
		state.status = key
		state.cx:status(status, opts)
	end
end

local function subtitle(state, now)
	local view, d = state.view, state.digest
	if view == nil or now == "failed" then
		return ""
	elseif now == "scanning" then
		return since_text(view.started)
	elseif now == "result" or now == "deleting" then
		return human(d.freed) .. " of old files freed"
	elseif now == "ended" and view.scans["old-file"].state ~= "done" then
		return ""
	elseif now ~= "ended" and state.list == "old-file" and #d.open > 0 then
		return limit_text(view.age) .. ", " .. human(d.open_size)
	end
	return plural(#view.rows + d.kept, "file row")
end

local function progress_row(label, done, total)
	return row({
		ui.text(label),
		ui.node("col", { grow = 1 }, { ui.progress(if total and total > 0 then done / total else nil, if total then done .. " of " .. total else "") }),
	}, { key = "progress", gap = "md", align = "center" })
end

local function tabs(state, now)
	local d = state.digest
	local unknown = now == "scanning" or now == "failed" or now == "stopped" or state.view.scans["old-file"].state ~= "done"
	local counts = {
		["old-file"] = if d and not unknown then tostring(#d.open) else "…",
		deleted = if d then tostring(#d.by_state.deleted) else "0",
		kept = if d and not unknown then tostring(d.kept) else "…",
	}
	local items = {}
	for _, list in LISTS do
		table.insert(items, { id = list.id, label = list.label, badge = counts[list.id] })
	end
	return ui.node("tabs", { key = "tabs", items = items, active = state.list })
end

local function hints(entries)
	local children = {}
	for _, entry in entries do
		local hint = ui.text({ ui.span(entry[1], "strong"), ui.span(" " .. entry[2], "muted") })
		hint.p.actions = if entry[3] then { click = entry[3] } else nil
		table.insert(children, hint)
	end
	return ui.node("row", { key = "hints", gap = "lg", wrap = true }, children)
end

local TICK = { "Space", "tick", "tick" }
local MOVE = { "↑↓", "move" }
local NEXT = { "Tab", "next list", "next" }
local ALL = { "a", "tick all", "tick_all" }

local function empty(title, note)
	return ui.node("col", { key = "empty", align = "center", gap = "sm", pad = { y = 4 } }, {
		ui.text(ui.span(title, "strong")),
		if note then ui.text(ui.span(note, "muted")) else nil,
	})
end

-- The key of the selected row in the list that shows, among `ids`.
local function cursor(state, ids)
	local at = math.clamp(state.cursors[state.list] or 1, 1, math.max(1, #ids))
	state.cursors[state.list] = at
	state.ids = ids
	return ids[at]
end

-- A closed list has no tick boxes, because none of its rows can be deleted.
local function old_files(state)
	local closed = state.view.ended
	local ids, rows = {}, {}
	for _, item in state.digest.open do
		table.insert(ids, tostring(item.id))
	end
	local selected = cursor(state, ids)
	for _, item in state.digest.open do
		table.insert(rows, {
			id = tostring(item.id),
			title = item.project,
			cells = {
				tick = if closed then "" else { button = {
					text = "", act = "tick", variant = if item.ticked then "primary" else "quiet",
					icon = if item.ticked then "check" else "fill-none",
				} },
				name = item.name,
				project = { ui.span(project_name(item), "muted") },
				age = { ui.span(age_text(item.age_seconds), "muted") },
				size = human(item.size),
			},
		})
	end
	return {
		ui.node("table", {
			key = "rows", selectable = true, selected = selected, rows = rows,
			cols = {
				{ id = "tick", head = "", priority = 4 },
				{ id = "name", head = "Made by", grow = 1, priority = 5 },
				{ id = "project", head = "Project", priority = 1 },
				{ id = "age", head = "Age", align = "end", priority = 2 },
				{ id = "size", head = "Size", align = "end", priority = 3 },
			},
		}),
		hints(if closed then { MOVE, NEXT } else { TICK, MOVE, NEXT, ALL }),
	}
end

-- One heading and table per group, with one cursor over all of them.
local function groups(state, list)
	local ids, children = {}, {}
	for _, group in list do
		for _, entry in group.rows do
			table.insert(ids, entry.id)
		end
	end
	local selected = cursor(state, ids)
	for _, group in list do
		table.insert(children, ui.node("col", { key = "group-" .. group.key, gap = "sm" }, {
			ui.node("text", { key = "head", spans = {
				ui.span(group.label, "strong"),
				ui.span("  " .. group.count, "muted"),
				ui.span(if group.note then "  " .. group.note else "", "muted"),
			} }),
			ui.node("table", {
				key = "rows", selectable = true, selected = selected, rows = group.rows,
				cols = {
					{ id = "word", priority = 2 },
					{ id = "name", grow = 1, priority = 3 },
					{ id = "note", grow = 1, priority = 1 },
				},
			}),
		}))
	end
	table.insert(children, hints({ MOVE, NEXT }))
	return children
end

-- What a settled row says, and the longer text of its tooltip.
local function result_note(item)
	if item.state == "deleted" then
		return human(item.freed) .. " of old files"
	elseif item.state == "partial" then
		local lines = {}
		for _, failure in item.failures do
			table.insert(lines, failure.path .. ": " .. failure.reason)
		end
		return item.failures[1].reason .. ", " .. human(item.freed) .. " freed", table.concat(lines, "\n")
	end
	return item.reason
end

local function deleted(state)
	local list = {}
	for _, result in RESULTS do
		local rows = {}
		for _, item in state.digest.by_state[result.state] do
			local note, title = result_note(item)
			table.insert(rows, {
				id = tostring(item.id), title = title or note,
				cells = { word = { text = { ui.span(result.label, result.tone) }, dot = result.tone }, name = item.name, note = { ui.span(note, "muted") } },
			})
		end
		if result.state == "failed" then
			for i, problem in state.view.problems do
				local note = problem.path .. ": " .. problem.reason
				table.insert(rows, {
					id = "problem-" .. i, title = note,
					cells = { word = { text = { ui.span("Failed", "error") }, dot = "error" }, name = "Flow storage was not compacted", note = { ui.span(note, "muted") } },
				})
			end
		end
		if #rows > 0 then
			table.insert(list, { key = result.state, label = result.label, count = #rows, note = result.note, rows = rows })
		end
	end
	if #list == 0 then
		return { empty(if state.view.deleting then "Checking the first row" else "Nothing deleted yet"), hints({ NEXT }) }
	end
	return groups(state, list)
end

local function kept(state)
	local list = {}
	for _, part in { { "kept", "Old files", "Too new or in use" }, { "withheld", "Not safe to judge", "Old files that cleanup could not check" } } do
		local rows, count = {}, 0
		for i, group in state.view.kept do
			if group.state == part[1] then
				count += group.count
				table.insert(rows, {
					id = tostring(i), title = group.reason,
					cells = {
						word = plural(group.count, "row"), name = group.reason,
						note = { ui.span(if group.size > 0 then human(group.size) else "", "muted") },
					},
				})
			end
		end
		if count > 0 then
			table.insert(list, { key = part[1], label = part[2], count = count, note = part[3], rows = rows })
		end
	end
	if #list == 0 then
		return { empty("Nothing was kept"), hints({ NEXT }) }
	end
	return groups(state, list)
end

local function main_view(state, now)
	local word, tone = headline(state, now)
	local children = {
		row({
			ui.text({ ui.span("Clean up", "title"), ui.span("  " .. subtitle(state, now), "muted") }),
			ui.badge(word, tone),
		}, { key = "head", justify = "between", align = "center" }),
	}
	local function add(nodes)
		for _, node in nodes do
			table.insert(children, node)
		end
	end
	local view = state.view
	if now == "scanning" then
		local scan = if view then view.scans["old-file"] else {}
		add({ progress_row("Old files", scan.done or 0, scan.total) })
	elseif now == "deleting" then
		add({ progress_row("Old files", state.digest.batch_done, state.digest.batch_size) })
	end
	if now == "ended" then
		add({ ui.card("This list is closed", {
			ui.text("Cleanup needs the omp session that started it, to see which other sessions are running. Start cleanup again from any omp session."),
		}, { key = "ended", tone = "error" }) })
	end
	add({ tabs(state, now) })
	if state.refused then
		add({ ui.card("Not deleted", { ui.text(state.refused) }, { tone = "warning", icon = "warning" }) })
	end
	if now == "stopped" then
		add({ ui.card("This window lost its cleanup", { ui.code(state.error) }, { tone = "error", icon = "error" }) })
	elseif now == "scanning" then
		add({ empty("No list yet") })
	elseif state.list == "deleted" then
		add(deleted(state))
	elseif now == "failed" then
		add({ ui.card("The old file scan failed", { ui.code(view.scans["old-file"].error) }, { tone = "error", icon = "error" }) })
	elseif now == "ended" and view.scans["old-file"].state ~= "done" then
		add({ empty("The old file scan did not finish"), hints({ NEXT }) })
	elseif state.list == "kept" then
		add(kept(state))
	elseif #state.digest.open > 0 then
		add(old_files(state))
	else
		add({ empty("Nothing left to decide", "Everything else is in use or protected."), hints({ NEXT }) })
	end
	return ui.node("col", { gap = "md" }, children)
end

local function dock_view(state, now)
	local finish = ui.button("Finish", { variant = "quiet", keys = { "q" }, actions = { click = "finish" } })
	local function line(status, buttons)
		return ui.col({ row({ status, row(buttons, { gap = "sm" }) }, { justify = "between", align = "center" }) })
	end
	local function note(text)
		return ui.text(ui.span(text, "muted"))
	end
	if now == "scanning" then
		return line(note("You can work elsewhere. The tab dot turns yellow when it needs you."), {})
	elseif now == "deleting" then
		return line(note("You can work elsewhere. The deletion goes on when this window closes."), {})
	elseif now == "waiting" then
		local count = #state.digest.ticked
		return line(ui.text({
			ui.span(count .. " ticked", "strong"),
			ui.span(if count > 0 then " · " .. plural(count, "old file row") else "", "muted"),
		}), {
			finish,
			ui.button("Delete " .. count, {
				variant = "danger", keys = { "d" }, actions = { click = "ask" },
				disabled = if count == 0 then "Tick at least one row" else nil,
			}),
		})
	elseif now == "result" and #state.digest.open > 0 then
		local open = #state.digest.open
		return line(note(plural(open, "old file row") .. (if open == 1 then " is" else " are") .. " still in the list."), { finish })
	end
	return line(note(""), { finish })
end

local function confirm_view(state)
	local rows = {}
	for _, item in state.confirm do
		table.insert(rows, {
			label = item.name,
			detail = project_name(item),
			value = human(item.size),
		})
	end
	return ui.col({ ui.node("overlay", {
		key = "confirm", size = "md", modal = true, foot = "layer.confirm.foot",
		head = { ui.span("Delete " .. plural(#rows, "old file row") .. "?", "error") },
	}, {
		ui.text(ui.span("This cannot be undone.", "muted")),
		ui.list(rows),
		ui.text(ui.span("Each item is checked again first. One that changed is skipped.", "muted")),
		row({
			ui.button("Back", { variant = "quiet", keys = { "esc" }, actions = { click = "back" } }),
			ui.button("Delete " .. #rows, { variant = "danger", keys = { "enter" }, actions = { click = "confirm" } }),
		}, { key = "foot", gap = "sm", justify = "end" }),
	}) })
end

local function send(state, command)
	if state.child then
		state.child:write(tern.json.encode(command) .. "\n")
	end
end

local function set_ticks(state, items, on)
	if #items == 0 then
		return
	end
	local ids = {}
	for _, item in items do
		table.insert(ids, item.id)
	end
	send(state, { ["do"] = "tick", rows = ids, on = on })
end

local function show_list(state, step)
	for i, list in LISTS do
		if list.id == state.list then
			state.list = LISTS[(i - 1 + step) % #LISTS + 1].id
			return
		end
	end
end

local function open_row(state, id)
	for _, item in state.digest.open do
		if tostring(item.id) == id then
			return item
		end
	end
	return nil
end

-- Every action has a key and a click. Both end here.
local function act(state, action, id)
	local now = phase(state)
	if state.confirm then
		if action == "back" then
			state.confirm = nil
		elseif action == "confirm" then
			local ids = {}
			for _, item in state.confirm do
				table.insert(ids, item.id)
			end
			state.confirm = nil
			state.list = "deleted"
			send(state, { ["do"] = "delete", rows = ids })
		else
			return false
		end
	elseif action == "next" then
		show_list(state, 1)
	elseif action == "previous" then
		show_list(state, -1)
	elseif action == "finish" and now == "stopped" then
		state.cx:exit(0)
	elseif action == "finish" and now ~= "scanning" and now ~= "deleting" then
		send(state, { ["do"] = "finish" })
	elseif now ~= "waiting" then
		return false
	elseif action == "ask" and #state.digest.ticked > 0 then
		state.refused = nil
		state.confirm = state.digest.ticked
	elseif state.list == "old-file" and action == "tick" then
		local item = open_row(state, id or state.ids[state.cursors["old-file"]])
		if item then
			set_ticks(state, { item }, not item.ticked)
		end
	elseif state.list == "old-file" and action == "tick_all" then
		set_ticks(state, state.digest.open, true)
	else
		return false
	end
	return true
end

local function clock(state)
	tern.timer(1000, function()
		if state.child and phase(state) == "scanning" then
			state.cx:render()
			clock(state)
		end
	end)
end

local function receive(state, line)
	local message = tern.json.decode(line)
	if message.gone or message.finished then
		state.cx:status(nil)
		state.cx:exit(0)
		return
	elseif message.refused then
		state.refused = message.refused
	else
		if message.ended and not (state.view and state.view.ended) then
			state.confirm, state.refused = nil, nil
		end
		state.view, state.digest = message, digest(message)
	end
	report_status(state)
	state.cx:render()
end

local function connect(state)
	state.child = tern.process.spawn({ SHELL, "-lc", 'exec bun "$@"', "vstack-clean", CLEANUP, "--home", state.home, "follow", state.run }, {
		stdout = function(line)
			receive(state, line)
		end,
		exit = function(result)
			state.child = nil
			if not state.closed and result.status ~= 0 then
				state.error = if result.stderr ~= "" then result.stderr else "cleanup-run.ts exited " .. result.status
				report_status(state)
				state.cx:render()
			end
		end,
	})
	clock(state)
end

local KEYS = { tab = "next", space = "tick", a = "tick_all", d = "ask", q = "finish", enter = "confirm", escape = "back" }

tern.block.define("window", {
	init = function(cx, args, saved)
		local state = {
			cx = cx, home = args[1], run = args[2], list = if saved then saved.list else LISTS[1].id,
			cursors = if saved and saved.cursors then saved.cursors else {}, ids = {},
		}
		connect(state)
		report_status(state)
		return state
	end,

	title = function(_state)
		return "Clean up"
	end,

	font = "sans",

	view = function(state, _cx)
		local now = phase(state)
		return {
			main = main_view(state, now),
			dock = dock_view(state, now),
			layer = if state.confirm then confirm_view(state) else nil,
		}
	end,

	key = function(state, key, _cx)
		if key.ctrl or key.alt or key.meta then
			return false
		end
		local name = key.name
		if not state.confirm and (name == "up" or name == "k" or name == "down" or name == "j") then
			local at = (state.cursors[state.list] or 1) + (if name == "up" or name == "k" then -1 else 1)
			state.cursors[state.list] = math.clamp(at, 1, math.max(1, #state.ids))
			return true
		end
		local action = if name == "tab" and key.shift then "previous" else KEYS[name]
		if action == nil or not act(state, action) then
			return false
		end
		report_status(state)
		return true
	end,

	event = function(state, ev, _cx)
		if ev.ev == "action" and type(ev.act) == "string" then
			act(state, ev.act, ev.item)
		elseif ev.ev == "select" and not state.confirm then
			if ev.id == "main.tabs" then
				state.list = ev.item
			else
				state.cursors[state.list] = table.find(state.ids, ev.item) or state.cursors[state.list]
			end
		end
		report_status(state)
	end,

	save = function(state)
		return { list = state.list, cursors = state.cursors }
	end,

	unmount = function(state, _cx)
		state.closed = true
		if state.child then
			state.child:kill()
		end
	end,
})
