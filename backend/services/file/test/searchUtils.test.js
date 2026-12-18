import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPathMap,
  buildSearchMatcher,
  clampSearchLimit,
  clampSearchOffset,
  filterByExtensions,
  findLineMatches,
  isExcludedPath,
  isSensitivePath,
  isWithinDirectory,
  looksLikeUnsafeRegex,
  normalizeReplacement,
  normalizeSearchQuery,
  parseExtensionFilter,
  replaceAllMatches,
  replaceOneMatch,
} from "../src/utils/searchUtils.js";

test("search queries are trimmed and validated", () => {
  assert.equal(normalizeSearchQuery("  hello  "), "hello");
  assert.equal(normalizeSearchQuery(""), null);
  assert.equal(normalizeSearchQuery("x".repeat(201)), null);
  assert.equal(normalizeSearchQuery(42), null);
});

test("excluded directories never appear in search results", () => {
  assert.equal(isExcludedPath("node_modules/react/index.js"), true);
  assert.equal(isExcludedPath(".git/config"), true);
  assert.equal(isExcludedPath("dist/bundle.js"), true);
  assert.equal(isExcludedPath("src/node_modules.ts"), false);
  assert.equal(isExcludedPath("src/index.js"), false);
  assert.equal(isExcludedPath("custom/skip/me.js", ["skip"]), true);
});

test("sensitive files are excluded from search", () => {
  assert.equal(isSensitivePath(".env"), true);
  assert.equal(isSensitivePath(".env.production"), true);
  assert.equal(isSensitivePath("config/serviceAccountKey.json"), true);
  assert.equal(isSensitivePath("google-services.json"), true);
  assert.equal(isSensitivePath("certs/server.key"), true);
  assert.equal(isSensitivePath("src/index.js"), false);
  assert.equal(isSensitivePath("environment.js"), false);
});

test("extension and directory filters are applied per path", () => {
  const extensions = parseExtensionFilter("js, .ts");
  assert.ok(extensions instanceof Set);
  assert.equal(filterByExtensions("src/app.js", extensions), true);
  assert.equal(filterByExtensions("src/app.ts", extensions), true);
  assert.equal(filterByExtensions("src/app.css", extensions), false);
  assert.equal(filterByExtensions("Makefile", extensions), false);
  assert.equal(filterByExtensions("src/app.js", null), true);

  assert.equal(isWithinDirectory("src/app.js", "src"), true);
  assert.equal(isWithinDirectory("src/app.js", ""), true);
  assert.equal(isWithinDirectory("test/app.js", "src"), false);
});

test("matchers escape literals, honour case and whole-word options", () => {
  const literal = buildSearchMatcher({ query: "a.b" }).matcher;
  assert.ok(literal.test("x a.b y"));
  assert.equal(literal.test("axb"), false);

  const insensitive = buildSearchMatcher({ query: "Hello" }).matcher;
  assert.ok(insensitive.test("hello world"));

  const sensitive = buildSearchMatcher({ query: "Hello", caseSensitive: true }).matcher;
  assert.equal(sensitive.test("hello world"), false);

  const wholeWord = buildSearchMatcher({ query: "cat", wholeWord: true }).matcher;
  assert.ok(wholeWord.test("a cat here"));
  assert.equal(wholeWord.test("concatenate"), false);
});

test("regex mode validates patterns and rejects unsafe ones", () => {
  const valid = buildSearchMatcher({ query: "foo\\d+", regex: true }).matcher;
  assert.ok(valid.test("foo123"));

  const invalid = buildSearchMatcher({ query: "([", regex: true });
  assert.equal(invalid.matcher, null);
  assert.match(invalid.error, /Invalid regular expression/);

  const unsafe = buildSearchMatcher({ query: "(a+)+$", regex: true });
  assert.equal(unsafe.matcher, null);
  assert.match(unsafe.error, /unsafe/);

  assert.equal(looksLikeUnsafeRegex("(a+)+"), true);
  assert.equal(looksLikeUnsafeRegex("a++"), true);
  assert.equal(looksLikeUnsafeRegex("foo\\d+"), false);
  assert.equal(looksLikeUnsafeRegex("x".repeat(130)), true);
});

test("line matches report 1-based positions and respect the cap", () => {
  const matcher = buildSearchMatcher({ query: "needle" }).matcher;
  const content = "first line\nneedle and needle\nthird";
  const matches = findLineMatches(content, matcher);
  assert.equal(matches.length, 2);
  assert.equal(matches[0].line, 2);
  assert.equal(matches[0].column, 1);
  assert.equal(matches[1].column, 12);
  assert.equal(matches[0].match, "needle");

  assert.equal(findLineMatches(content, matcher, { maxMatches: 1 }).length, 1);
  assert.deepEqual(findLineMatches("no match", matcher), []);
});

test("empty regex matches cannot loop forever", () => {
  const matcher = buildSearchMatcher({ query: "x*", regex: true }).matcher;
  const matches = findLineMatches("abc", matcher, { maxMatches: 5 });
  assert.ok(matches.length <= 5);
});

test("search limit and offset are clamped", () => {
  assert.equal(clampSearchLimit("25"), 25);
  assert.equal(clampSearchLimit("9999"), 200);
  assert.equal(clampSearchLimit("nope"), 50);
  assert.equal(clampSearchOffset("-4"), 0);
  assert.equal(clampSearchOffset("12"), 12);
});

test("replacements are validated and literal replacements keep dollar signs", () => {
  assert.equal(normalizeReplacement("new text"), "new text");
  assert.equal(normalizeReplacement(""), "");
  assert.equal(normalizeReplacement(null), null);
  assert.equal(normalizeReplacement("x".repeat(1001)), null);

  const literal = buildSearchMatcher({ query: "price" }).matcher;
  const result = replaceAllMatches("price = price", literal, "$5");
  assert.equal(result.count, 2);
  assert.equal(result.content, "$5 = $5");
});

test("regex replacements support group references", () => {
  const matcher = buildSearchMatcher({ query: "(\\w+)@(\\w+)", regex: true }).matcher;
  const grouped = replaceAllMatches("ada@math", matcher, "$2:$1", { allowGroups: true });
  assert.equal(grouped.count, 1);
  assert.equal(grouped.content, "math:ada");

  const literalGroups = replaceAllMatches("ada@math", matcher, "$2:$1");
  assert.equal(literalGroups.content, "$2:$1");
});

test("single replacement targets the exact search result position", () => {
  const matcher = buildSearchMatcher({ query: "needle" }).matcher;
  const content = "first\nneedle and needle\nthird";
  const second = replaceOneMatch(
    content,
    matcher,
    { line: 2, column: 12, matchText: "needle" },
    "X",
  );
  assert.equal(second.replaced, true);
  assert.equal(second.content, "first\nneedle and X\nthird");

  const stale = replaceOneMatch(
    content,
    matcher,
    { line: 2, column: 1, matchText: "other" },
    "X",
  );
  assert.equal(stale.replaced, false);
  assert.equal(stale.content, content);

  const badLine = replaceOneMatch(content, matcher, { line: 99, column: 1 }, "X");
  assert.equal(badLine.replaced, false);
});

test("path map mirrors the project hierarchy with the root skipped", () => {
  const root = { _id: "r", name: "project", parentId: null };
  const folder = { _id: "f", name: "src", parentId: "r" };
  const file = { _id: "a", name: "index.js", parentId: "f" };
  const top = { _id: "b", name: "README.md", parentId: "r" };
  const map = buildPathMap([root, folder, file, top]);
  assert.equal(map.get("a"), "src/index.js");
  assert.equal(map.get("b"), "README.md");
  assert.equal(map.get("f"), "src");
});
