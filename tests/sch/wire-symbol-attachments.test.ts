import { expect, test } from "bun:test"
import { Pts, Stroke, Wire, Xy } from "kicadts"
import { splitWireAtPoints } from "lib/schematic/stages/utils/splitWireAtPoints"

test.each([
  [
    [5.08, 0],
    [0, 0],
    [2.54, 0],
  ],
  [
    [0, 5.08],
    [0, 0],
    [0, 2.54],
  ],
  [
    [5.08, 5.08],
    [0, 0],
    [2.54, 2.54],
  ],
])(
  "repeated symbol anchors create no zero-length wires (%j)",
  (start, end, anchor) => {
    const wire = new Wire()
    wire.points = new Pts([
      new Xy(start![0]!, start![1]!),
      new Xy(end![0]!, end![1]!),
    ])
    wire.stroke = new Stroke()
    wire.stroke.width = 0.254
    wire.stroke.type = "default"
    const segments = splitWireAtPoints(wire, [
      { x: anchor![0]!, y: anchor![1]! },
      { x: anchor![0]!, y: anchor![1]! },
      { x: start![0]!, y: start![1]! },
      { x: end![0]!, y: end![1]! },
      { x: 2.54, y: 1.27 },
      { x: 7.62, y: 7.62 },
    ])
    const coordinates = (part: Wire) =>
      part.points!.points.map((point) => {
        if (!(point instanceof Xy)) throw new Error("Expected wire endpoint")
        return [point.x, point.y]
      })
    expect(segments.map(coordinates)).toEqual([
      [start, anchor],
      [anchor, end],
    ])
    expect(segments.every((part) => part.stroke === wire.stroke)).toBe(true)
    expect(coordinates(wire)).toEqual([start, end])
  },
)
