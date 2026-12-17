import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"

test("via-to-via trace segment preserves via transition layer and per-point width", () => {
  const circuitJson: CircuitJson = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 30,
      height: 20,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "pcb_trace_0",
      route: [
        { route_type: "wire", x: 0, y: 0, width: 0.15, layer: "top" },
        {
          route_type: "via",
          x: 2,
          y: 0,
          from_layer: "top",
          to_layer: "bottom",
        },
        {
          route_type: "via",
          x: 8,
          y: 0,
          from_layer: "bottom",
          to_layer: "top",
        },
        { route_type: "wire", x: 10, y: 0, width: 0.15, layer: "top" },
      ],
    },
  ]

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const pcb = converter.getOutput()

  expect(pcb.segments).toHaveLength(3)
  expect(pcb.segments.map((s) => s.layer?.names?.[0])).toEqual([
    "F.Cu",
    "B.Cu",
    "F.Cu",
  ])
  expect(pcb.segments.map((s) => s.width)).toEqual([0.15, 0.15, 0.15])
})

test("multi-layer consecutive vias preserve inner copper layers and zero-length transitions", () => {
  const circuitJson: CircuitJson = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 40,
      height: 20,
      thickness: 1.6,
      num_layers: 4,
      material: "fr4",
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "pcb_trace_0",
      route: [
        { route_type: "wire", x: 0, y: 0, width: 0.18, layer: "top" },
        { route_type: "wire", x: 2, y: 0, width: 0.18, layer: "top" },
        {
          route_type: "via",
          x: 2,
          y: 0,
          from_layer: "top",
          to_layer: "inner1",
        },
        {
          route_type: "via",
          x: 6,
          y: 0,
          from_layer: "inner1",
          to_layer: "inner2",
        },
        {
          route_type: "via",
          x: 10,
          y: 0,
          from_layer: "inner2",
          to_layer: "bottom",
        },
        { route_type: "wire", x: 10, y: 0, width: 0.18, layer: "bottom" },
        { route_type: "wire", x: 14, y: 0, width: 0.18, layer: "bottom" },
      ],
    },
  ]

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const pcb = converter.getOutput()

  expect(pcb.segments).toHaveLength(4)
  expect(pcb.segments.map((s) => s.layer?.names?.[0])).toEqual([
    "F.Cu",
    "In1.Cu",
    "In2.Cu",
    "B.Cu",
  ])
  expect(pcb.segments.map((s) => s.width)).toEqual([0.18, 0.18, 0.18, 0.18])
})

test("trace starting directly with a via-to-via segment uses via to_layer instead of F.Cu fallback", () => {
  const circuitJson: CircuitJson = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 20,
      height: 20,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "pcb_trace_0",
      route: [
        {
          route_type: "via",
          x: 0,
          y: 0,
          from_layer: "top",
          to_layer: "bottom",
        },
        {
          route_type: "via",
          x: 5,
          y: 0,
          from_layer: "bottom",
          to_layer: "top",
        },
      ],
    },
  ]

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const pcb = converter.getOutput()

  expect(pcb.segments).toHaveLength(1)
  expect(pcb.segments[0]!.layer?.names?.[0]).toBe("B.Cu")
})
