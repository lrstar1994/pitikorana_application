import assert from "node:assert/strict";
import test from "node:test";
import { searchPeople } from "../src/lib/person-search.ts";
import { people } from "../app/data.ts";

function namesFor(query) {
  return searchPeople(people, query).map((person) => person.name);
}

test("retrouve un nom sans accent", () => {
  assert.ok(namesFor("Rakoto").includes("RAKOTO Honoré"));
});

test("retrouve un prénom avec ou sans accent et sans tenir compte de la casse", () => {
  for (const query of ["Honoré", "Honore", "honoré", "HONORE"]) {
    assert.deepEqual(namesFor(query), ["RAKOTO Honoré"]);
  }
});

test("accepte une recherche partielle", () => {
  assert.deepEqual(namesFor("hono"), ["RAKOTO Honoré"]);
});

test("accepte l’ordre nom-prénom inversé et les espaces multiples", () => {
  assert.deepEqual(namesFor("Rakoto   Honoré"), ["RAKOTO Honoré"]);
  assert.deepEqual(namesFor("Honoré Rakoto"), ["RAKOTO Honoré"]);
});

test("recherche le nom d’usage", () => {
  assert.deepEqual(namesFor("Dada"), ["RAKOTO Honoré"]);
});

test("recherche le téléphone", () => {
  assert.deepEqual(namesFor("034 04"), ["RAKOTO Honoré"]);
});

test("retourne une liste vide lorsqu’aucune personne ne correspond", () => {
  assert.deepEqual(namesFor("TSY MISY"), []);
});
