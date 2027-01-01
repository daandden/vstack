local WINDOW = "vstack-clean.window"

tern.css("window", [[
.sf-region[data-surface="plugin.vstack-clean.window"]:is(.sf-main, .sf-dock) {
	padding-inline: calc(20px * var(--tn-zoom, 1));
}
.sf-main[data-surface="plugin.vstack-clean.window"] {
	padding-block: calc(12px * var(--tn-zoom, 1));
}
.sf-main[data-surface="plugin.vstack-clean.window"] .sf-tbl-row .sf-button.only-ic {
	inline-size: 1.15em;
	block-size: 1.15em;
	min-inline-size: 0;
	padding: 0;
	border-radius: 0.3em;
}
.sf-region[data-surface="plugin.vstack-clean.window"] [data-id$=".uncompared"] {
	max-block-size: 8lh;
	overflow-y: auto;
}
]])

local function tiled_owner(cx, pane)
	local tab = cx.session:tab_of(pane)
	local layout = if tab then cx.session:layout(tab) else nil
	for _, float in (if layout then layout.floats else {}) do
		if float.pane == pane then
			return float.over
		end
	end
	return pane
end

tern.route.open(function(request, cx)
	local home, caller, run = string.match(request.path, "^(.+)/%.vstack/clean%-window/(%d+)/(%x+)$")
	if home == nil or cx.session:pane(tonumber(caller)) == nil then
		return nil
	end
	-- One window per run: a second start moves it beside the omp that asked. The record keeps the ticks.
	for _, pane in cx.session:panes() do
		if pane.block == WINDOW then
			cx.layout:close(pane.pane)
		end
	end
	-- An unclaimed path makes `tern open` fail, so the start reports a window that did not open.
	local owner = tiled_owner(cx, tonumber(caller))
	local pane = cx.layout:split(owner, "right", { block = WINDOW, args = { home, run } }, { focus = false })
	return if pane then { handled = true } else nil
end)
