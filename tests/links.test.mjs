import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import luaparse from 'luaparse';
import { createVM } from './lua-vm.mjs';

const root = resolve(process.env.DISCODICXP_BUILD || 'dist/DiscodicXP');

test('video links are clickable in V2, reuse the copy dialog and keep quest clicks working', async () => {
  const functions = await readFile(resolve(root, 'functions.lua'), 'utf8');
  const start = functions.indexOf('function addon.LinkOnClick(self)');
  const end = functions.indexOf('function addon.functions.cast(', start);
  assert.ok(start >= 0 && end > start);
  const core = await readFile(resolve(root, 'UI/V2/Core.lua'), 'utf8');
  const ast = luaparse.parse(core, { ranges: true, luaVersion: '5.1' });
  const register = ast.body.find(node => node.type === 'FunctionDeclaration' &&
    node.identifier?.identifier?.name === 'RegisterDXPV2ActiveStepItem');
  const names = ['layoutElements', 'elementTextOnHyperlinkClick', 'elementRowOnClick', 'updateElementRowText'];
  const callbacks = names.map(name => {
    const node = register.body.find(node => node.type === 'FunctionDeclaration' && node.identifier?.name === name);
    assert.ok(node, `Missing row callback: ${name}`);
    return core.slice(...node.range);
  });
  const vm = createVM();
  try {
    vm.run(`
      addon = {functions = {}, settings = {profile = {}}, icons = {}, ReplaceNpcIds = function(text) return text end}
      StaticPopupDialogs = {}
      local function noop() end
      box = {SetWidth = noop, SetText = function(self, value) self.text = value end,
        HighlightText = function(self) self.highlighted = true end, SetFocus = function(self) self.focused = true end}
      popup = {GetEditBox = function() return box end, Hide = function(self) self.hidden = true end}
      box.GetParent = function() return popup end
      function StaticPopup_Show(name) shown = (shown or 0) + 1; StaticPopupDialogs[name].OnShow(popup) end
      function SetItemRef(link) questLink = link end
      function getglobal(name) assert(name == "StaticPopup1EditBox"); return box end
      row = {text = {ClearAllPoints = noop, SetPoint = noop, SetWidth = noop,
          SetText = function(self, text) self.text = text end, GetText = function(self) return self.text end,
          GetStringWidth = function() return 100 end, GetStringHeight = function() return 16 end},
        icon = {IsShown = function() return true end},
        hoverFrame = {ClearAllPoints = noop, SetPoint = noop, SetSize = noop,
          SetShown = function(self, value) self.shown = not not value end},
        SetWidth = noop, SetHeight = noop, ClearAllPoints = noop, SetPoint = noop}
      row.hoverFrame.row = row
      widget = {elementRows = {row}, activeElementRows = 1, content = {GetWidth = function() return 300 end}, SetHeight = noop}
    `);
    vm.run('local addon = addon; local L = function(text) return text end;\n' + functions.slice(start, end));
    vm.run('local addon = addon; local L = function(text) return text end; local format = string.format; ' +
      'local max, min, abs = math.max, math.min, math.abs;\n' + callbacks.join('\n') + `
      layoutRows = layoutElements
      clickRow = elementRowOnClick
      refreshRow = updateElementRowText
    `);
    vm.run(`
      local url = "https://www.youtube.com/watch?v=example-test&t=42"
      row.element = addon.functions.link("fixture", "Watch the video", url)
      refreshRow(row, row.element)
      layoutRows(widget)
      assert(row.hoverFrame.shown, "The video link has no clickable region")
      clickRow(row.hoverFrame, "LeftButton")
      assert(shown == 1 and box.text == url and box.highlighted and box.focused)
      assert(addon.url == nil and not row.element.skip and not row.element.completed)
      popup.GetEditBox = nil
      popup.editBox = box
      clickRow(row.hoverFrame, "LeftButton")
      assert(shown == 2 and box.text == url)
      popup.editBox = nil
      popup.GetName = function() return "StaticPopup1" end
      local legacy = {element = row.element, highlight = {Show = function() end},
        SetScript = function(self, event, callback) self[event] = callback end}
      addon.functions.link(legacy)
      legacy.OnMouseDown(legacy)
      assert(shown == 3 and box.text == url, "Legacy link handling regressed")
      StaticPopupDialogs.DXP_Link.EditBoxOnEscapePressed(box)
      assert(popup.hidden)
      row.element = {text = "A normal objective"}
      refreshRow(row, row.element)
      widget.dxpElementsDirty = true
      layoutRows(widget)
      assert(not row.hoverFrame.shown, "Reused rows retain a video click region")
      clickRow(row.hoverFrame, "LeftButton")
      assert(shown == 3)
      row.dxpQuestLink = "quest:123"
      widget.dxpElementsDirty = true
      layoutRows(widget)
      assert(row.hoverFrame.shown)
      clickRow(row.hoverFrame, "LeftButton")
      assert(questLink == "quest:123" and shown == 3)
    `);
  } finally { vm.close(); }
});
