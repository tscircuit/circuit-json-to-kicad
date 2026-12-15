import { describe, expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"
import { applyToPoint } from "transformation-matrix"
import { isPointInsideEdgeCuts } from "../fixtures/is-point-inside-edge-cuts"

const BOARD = {
  type: "pcb_board" as const,
  pcb_board_id: "pcb_board_0",
  center: { x: 0, y: 0 },
  width: 20,
  height: 20,
  thickness: 1.6,
  num_layers: 2,
  material: "fr4" as const,
}

const convertAndVerifyClosedEdgeCuts = (circuitJson: CircuitJson) => {
  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const edges = converter
    .getOutput()
    .graphicLines.filter((line) => line.layer?.names[0] === "Edge.Cuts")
  expect(edges.length).toBeGreaterThanOrEqual(4)

  const vertexDegree: Record<string, number> = {}
  for (const edge of edges) {
    const startKey = `${edge.start!.x.toFixed(4)},${edge.start!.y.toFixed(4)}`
    const endKey = `${edge.end!.x.toFixed(4)},${edge.end!.y.toFixed(4)}`
    vertexDegree[startKey] = (vertexDegree[startKey] ?? 0) + 1
    vertexDegree[endKey] = (vertexDegree[endKey] ?? 0) + 1
  }
  for (const degree of Object.values(vertexDegree)) {
    expect(degree % 2).toBe(0)
  }

  return { edges, c2kMatPcb: converter.ctx.c2kMatPcb! }
}

describe("pcb_cutout path Edge.Cuts export", () => {
  test("exports a continuous straight path cutout as a closed slot subtracted from the board", () => {
    const { edges, c2kMatPcb } = convertAndVerifyClosedEdgeCuts([
      BOARD,
      {
        type: "pcb_cutout",
        pcb_cutout_id: "cutout_straight",
        shape: "path",
        route: [
          { x: -5, y: 0 },
          { x: 5, y: 0 },
        ],
        slot_width: 2,
      },
    ])

    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 0, y: 0 })),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(
        edges,
        applyToPoint(c2kMatPcb, { x: -4.5, y: 0.8 }),
      ),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(
        edges,
        applyToPoint(c2kMatPcb, { x: 4.5, y: -0.8 }),
      ),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 0, y: 1.3 })),
    ).toBe(true)
    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 5.3, y: 0 })),
    ).toBe(true)
  })

  test("preserves rounded corners when slot_corner_radius is set", () => {
    const { edges, c2kMatPcb } = convertAndVerifyClosedEdgeCuts([
      BOARD,
      {
        type: "pcb_cutout",
        pcb_cutout_id: "cutout_rounded",
        shape: "path",
        route: [
          { x: -5, y: 0 },
          { x: 5, y: 0 },
        ],
        slot_width: 2,
        slot_corner_radius: 1,
      },
    ])

    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 4.2, y: 0.2 })),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 4.9, y: 0.9 })),
    ).toBe(true)
    expect(
      isPointInsideEdgeCuts(
        edges,
        applyToPoint(c2kMatPcb, { x: -4.9, y: -0.9 }),
      ),
    ).toBe(true)
  })

  test("splits dashed path cutouts using slot_length and space_between_slots", () => {
    const { edges, c2kMatPcb } = convertAndVerifyClosedEdgeCuts([
      BOARD,
      {
        type: "pcb_cutout",
        pcb_cutout_id: "cutout_dashed",
        shape: "path",
        route: [
          { x: -7, y: 0 },
          { x: 7, y: 0 },
        ],
        slot_width: 2,
        slot_length: 4,
        space_between_slots: 2,
      },
    ])

    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: -5, y: 0 })),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 1, y: 0 })),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 6, y: 0 })),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: -2, y: 0 })),
    ).toBe(true)
    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 4, y: 0 })),
    ).toBe(true)
  })

  test("merges multi-segment L-shaped path cutouts cleanly at corners", () => {
    const { edges, c2kMatPcb } = convertAndVerifyClosedEdgeCuts([
      BOARD,
      {
        type: "pcb_cutout",
        pcb_cutout_id: "cutout_l_shape",
        shape: "path",
        route: [
          { x: -6, y: -4 },
          { x: 4, y: -4 },
          { x: 4, y: 6 },
        ],
        slot_width: 2,
      },
    ])

    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: -2, y: -4 })),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 4, y: -4 })),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 4, y: 2 })),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(
        edges,
        applyToPoint(c2kMatPcb, { x: 2.2, y: -2.2 }),
      ),
    ).toBe(true)
    expect(
      isPointInsideEdgeCuts(
        edges,
        applyToPoint(c2kMatPcb, { x: 5.5, y: -5.5 }),
      ),
    ).toBe(true)
  })

  test("clips edge-crossing path cutouts into clean board notches", () => {
    const { edges, c2kMatPcb } = convertAndVerifyClosedEdgeCuts([
      BOARD,
      {
        type: "pcb_cutout",
        pcb_cutout_id: "cutout_notch",
        shape: "path",
        route: [
          { x: 6, y: 0 },
          { x: 12, y: 0 },
        ],
        slot_width: 4,
      },
    ])

    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 8, y: 0 })),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 8, y: 3 })),
    ).toBe(true)
    expect(
      isPointInsideEdgeCuts(edges, applyToPoint(c2kMatPcb, { x: 4, y: 0 })),
    ).toBe(true)
  })

  test("supports single-point path cutouts and skips degenerate inputs safely", () => {
    const { edges: singleEdges, c2kMatPcb: singleMat } =
      convertAndVerifyClosedEdgeCuts([
        BOARD,
        {
          type: "pcb_cutout",
          pcb_cutout_id: "cutout_point",
          shape: "path",
          route: [{ x: 0, y: 0 }],
          slot_width: 2,
          slot_corner_radius: 1,
        },
      ])

    expect(
      isPointInsideEdgeCuts(
        singleEdges,
        applyToPoint(singleMat, { x: 0, y: 0 }),
      ),
    ).toBe(false)
    expect(
      isPointInsideEdgeCuts(
        singleEdges,
        applyToPoint(singleMat, { x: 2, y: 0 }),
      ),
    ).toBe(true)

    const { edges: degenerateEdges, c2kMatPcb: degenerateMat } =
      convertAndVerifyClosedEdgeCuts([
        BOARD,
        {
          type: "pcb_cutout",
          pcb_cutout_id: "cutout_zero_width",
          shape: "path",
          route: [
            { x: -4, y: 0 },
            { x: 4, y: 0 },
          ],
          slot_width: 0,
        },
        {
          type: "pcb_cutout",
          pcb_cutout_id: "cutout_empty",
          shape: "path",
          route: [],
          slot_width: 2,
        },
      ])

    expect(degenerateEdges).toHaveLength(4)
    expect(
      isPointInsideEdgeCuts(
        degenerateEdges,
        applyToPoint(degenerateMat, { x: 0, y: 0 }),
      ),
    ).toBe(true)
  })
})
