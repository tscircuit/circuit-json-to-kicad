import { expect, test } from "bun:test"
import { getSchematicWireIslands } from "lib/schematic/stages/utils/getSchematicWireIslands"

test("crossing wires stay separate until a junction connects them", () => {
  const horizontal = { from: { x: 0, y: 5.08 }, to: { x: 10.16, y: 5.08 } }
  const vertical = { from: { x: 5.08, y: 0 }, to: { x: 5.08, y: 10.16 } }
  const segments = [horizontal, vertical]
  expect(getSchematicWireIslands({ segments, junctions: [] })).toEqual([
    [horizontal],
    [vertical],
  ])
  expect(
    getSchematicWireIslands({ segments, junctions: [{ x: 5.08, y: 5.08 }] }),
  ).toEqual([[horizontal, vertical]])
})
