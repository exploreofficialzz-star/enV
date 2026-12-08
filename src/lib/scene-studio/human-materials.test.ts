import test from "node:test";
import assert from "node:assert/strict";
import { humanMaterialColour, humanMaterialRole } from "./human-materials.ts";

test("human material roles require one explicit semantic token", () => {
  assert.equal(humanMaterialRole("Skin_Material"), "skin");
  assert.equal(humanMaterialRole("Hair.001"), "hair");
  assert.equal(humanMaterialRole("Jacket_Mat"), "shirt");
  assert.equal(humanMaterialRole("Trousers"), "pants");
  assert.equal(humanMaterialRole("Body"), undefined);
  assert.equal(humanMaterialRole("Material_01"), undefined);
  assert.equal(humanMaterialRole("Skin_Shirt"), undefined);
});

test("only explicitly described colours are returned for a verified material role", () => {
  const appearance = { skin: "#6b4226", hairColor: "#1f1f24", shirt: "#d64545" };
  assert.deepEqual(humanMaterialColour("Skin", appearance), { role: "skin", colour: "#6b4226" });
  assert.deepEqual(humanMaterialColour("Hair", appearance), { role: "hair", colour: "#1f1f24" });
  assert.deepEqual(humanMaterialColour("Shirt", appearance), { role: "shirt", colour: "#d64545" });
  assert.equal(humanMaterialColour("Pants", appearance), undefined);
  assert.equal(humanMaterialColour("Body", appearance), undefined);
});
