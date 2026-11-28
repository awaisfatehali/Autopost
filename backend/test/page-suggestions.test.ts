import assert from "node:assert/strict";
import test from "node:test";

import { matchCustom, suggestPages, type KnownPage } from "../src/content/page-suggestions";

const siteUrl = "https://example.com";

function page(path: string, title: string, h1 = title): KnownPage {
  return { path, title, h1, pageType: "", foldKey: "", href: `${siteUrl}${path}` };
}

test("suggestions skip a covered service, fold alias pages, and reject an existing custom name", () => {
  const pages = [
    page("/about/index.html", "About us", "About"),
    page("/about/", "About us", "About"),
    page("/catering.html", "Catering", "Catering"),
  ];
  const result = suggestPages({ services: ["Catering", "Breakfast"], locations: [], serviceAreas: [], siteUrl, pages });
  assert.equal(result.suggestions.some((item) => item.label === "Breakfast" && item.pageType === "service" && item.reason === "No page mentions Breakfast yet."), true);
  assert.equal(result.suggestions.some((item) => item.label === "Catering"), false);
  assert.equal(result.pages.filter((item) => item.leaf === "about").length, 1);
  assert.equal([...result.suggestions, ...result.other].some((item) => item.label === "About"), false);
  assert.equal(result.suggestions.find((item) => item.label === "Breakfast")?.address, "/breakfast.html");
  const named = matchCustom("Catering", pages, result.suggestions, siteUrl);
  assert.equal(named.status, "exists");
  const aliased = matchCustom("about", pages, result.suggestions, siteUrl);
  assert.equal(aliased.status, "exists");
});
