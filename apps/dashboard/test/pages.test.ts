import { test } from "node:test";
import assert from "node:assert/strict";
import { categories, gameName, inCategory, matches, pageLabel } from "../src/pages.ts";
const G = "games.thesportzine.com";
const P = [["/", 9], ["/about/", 1], ["/football/a/", 5], ["/football/b/", 4], [`${G}/`, 3], [`${G}/ipl-auction/`, 6], [`${G}/ipl-auction/room-x4zbf`, 1], [`${G}/solo-run/`, 2]].map(([name, n]) => ({ name: name as string, n: n as number }));
test("categories need two pages and add up their views", () => {
  assert.deepEqual(categories(P).map(c => [c.label, c.n]), [[G, 12], ["Football", 9], ["IPL auction", 7]]);
});
test("a category holds exactly the pages it counted", () => {
  for (const c of categories(P)) assert.equal(P.filter(p => inCategory(p.name, c.key)).reduce((a, p) => a + p.n, 0), c.n, c.label);
  assert.equal(inCategory("/football-extra/x", "/football/"), false);
});
test("search needs every word, in any order", () => {
  assert.deepEqual(P.filter(p => matches(p.name, "room IPL")).map(p => p.n), [1]);
  assert.equal(P.filter(p => matches(p.name, "  ")).length, P.length);
});
test("a game's name comes from its folder", () => {
  assert.equal(gameName(`${G}/save-manchester-united/`), "Save Manchester United"); assert.equal(gameName(`${G}/ipl-auction/room-x4zbf`), "IPL Auction"); assert.equal(gameName(`${G}/`), G);
});
test("a page is called by its own title, else by its address in words", () => {
  assert.equal(pageLabel("/football/x-12617/", "Fans boo Fofana | The Sportzine"), "Fans boo Fofana"); assert.equal(pageLabel("/a/", "Win \u2013 The Sportzine"), "Win"); assert.equal(pageLabel("/a/", "Score 2-1 at home"), "Score 2-1 at home");
  assert.equal(pageLabel("/football/chelsea-boo-wesley-fofana-12617/"), "Chelsea boo wesley fofana"); assert.equal(pageLabel("/"), "Home page"); assert.equal(pageLabel(`${G}/`), G); assert.equal(pageLabel("/fpl-tips-gw15", " | The Sportzine"), "FPL tips gw15");
});
