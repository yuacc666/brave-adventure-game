import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the Hero Adventure main menu", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>勇者大冒险｜第一章测试版<\/title>/i);
  assert.match(html, /第一章可玩测试版/);
  assert.match(html, /继续游戏/);
  assert.match(html, /新游戏/);
  assert.match(html, /同机双人/);
  assert.doesNotMatch(html, /Your site is taking shape|react-loading-skeleton|codex-preview/i);
});

test("keeps v3.2 chapter-one gameplay and original assets wired", async () => {
  const [page, layout, game] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/game/GameCanvas.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(layout, /title:\s*"勇者大冒险｜第一章测试版"/);
  assert.match(page, /GameCanvas/);
  assert.match(game, /基础剑术/);
  assert.match(game, /冲锋突刺/);
  assert.match(game, /森冠鹿王/);
  assert.doesNotMatch(game, /moduleIndex|疾风连刃|破岩重刃|奥术剑锋/);
  assert.match(game, /古树圣坛 · 检查点已激活/);
  assert.match(game, /mode\s*===\s*"coop"/);

  await Promise.all([
    access(new URL("../人物素材图/10_交付导出/Desktop_1x/ch01_hero_actions_v2.png", import.meta.url)),
    access(new URL("../人物素材图/10_交付导出/Desktop_1x/ch01_enemies_atlas_v1.png", import.meta.url)),
    access(new URL("../游戏音乐/第一章地图/ch01_singing_forest_v1.wav", import.meta.url)),
  ]);
});

test("enemy and boss attack modules are data driven", async()=>{
  const specs=await readFile(new URL("../app/game/core/specs.ts",import.meta.url),"utf8");
  for(const name of ["弹身扑击","晨露胶痕","撕咬","伏低冲刺","抛物线孢子","甲壳震顶","苔角冲撞","菌盾反击","菌矛突刺","赤冠震荡","木臂横扫","双臂砸地","核心直线脉冲","藤蔓缠地","鹿角散射孢枝","根核爆震"]) assert.match(specs,new RegExp(name));
  assert.match(specs,/cooldown:\s*13/);assert.match(specs,/prep:\s*2/);assert.match(specs,/easy:\{hp:\.82,damage:\.75/);
});
