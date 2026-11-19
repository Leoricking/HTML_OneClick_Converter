const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const source=fs.readFileSync(path.join(__dirname,'../capture.js'),'utf8');
const c={chrome:{runtime:{onMessage:{addListener(){}}}}};vm.createContext(c);vm.runInContext(source,c);
// Simulate a full-height side rail with a 164px banner above it.
// Both masking and final overlay must protect the banner and footer.
const panel={startCss:164};
const top=c.getCapturePanelMask(panel,0,600,1800);
assert.strictEqual(top.top,164);assert.strictEqual(top.height,436);
assert.strictEqual(c.getCapturePanelMask(panel,0,150,1800),null);
const footer=c.getCapturePanelMask(panel,1700,1950,1800);
assert.strictEqual(footer.top,1700);assert.strictEqual(footer.height,100);
const part=c.getCapturePanelMask(panel,100,200,1800);
assert.strictEqual(part.top,164);assert.strictEqual(part.height,36);
assert(source.includes('startCss: Math.max(headerBottom, rect.top + window.scrollY, 0)'));
assert(source.includes('const panelMask = getCapturePanelMask(panel, Math.max(strip.y, part.startCss)'));
console.log('PASS: side rail composition excludes banner and footer, including split-canvas boundaries');
