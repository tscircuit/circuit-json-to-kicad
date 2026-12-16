import type {
  CircuitJson,
  PcbCopperPour,
  PcbCopperPourBRep,
  PcbCopperPourPolygon,
  PcbCopperPourRect,
} from "circuit-json"
import type { KicadPcb } from "kicadts"
import {
  Layer,
  Pts,
  Xy,
  Zone,
  ZoneConnectPads,
  ZoneFill,
  ZoneFilledPolygon,
  ZoneHatch,
  ZonePolygon,
} from "kicadts"
import {
  applyToPoint,
  compose,
  type Matrix,
  rotate,
  translate,
} from "transformation-matrix"
import {
  type ConverterContext,
  ConverterStage,
  type PcbNetInfo,
} from "../../types"
import { getKicadLayer } from "../utils/layerMapping"
import { generateDeterministicUuid } from "./utils/generateDeterministicUuid"

const isPcbCopperPour = (
  element: CircuitJson[number],
): element is PcbCopperPour => element.type === "pcb_copper_pour"

const getCopperPours = (circuitJson: CircuitJson): PcbCopperPour[] =>
  circuitJson.filter(isPcbCopperPour)

const getCopperPourNetInfo = (
  pour: PcbCopperPour,
  ctx: ConverterContext,
): PcbNetInfo | undefined => {
  let connectivityKey = pour.source_net_id

  if (connectivityKey) {
    const sourceNet = ctx.db.source_net?.get(connectivityKey)
    connectivityKey =
      sourceNet?.subcircuit_connectivity_map_key || sourceNet?.source_net_id
  }

  if (!connectivityKey) return undefined

  return ctx.pcbNetMap?.get(connectivityKey)
}

const convertPointsToKicadXy = (
  points: readonly { x: number; y: number }[] | undefined,
  c2kMatPcb: Matrix,
): Xy[] => {
  return (points ?? []).map((point) => {
    const transformedPoint = applyToPoint(c2kMatPcb, point)
    return new Xy(transformedPoint.x, transformedPoint.y)
  })
}

const rotateRingToStartAtTopRight = (points: Xy[]): Xy[] => {
  if (points.length < 2) return points

  let startIndex = 0
  for (let i = 1; i < points.length; i++) {
    const point = points[i]
    const startPoint = points[startIndex]
    if (!point || !startPoint) continue

    if (
      point.x > startPoint.x ||
      (point.x === startPoint.x && point.y > startPoint.y)
    ) {
      startIndex = i
    }
  }

  return [...points.slice(startIndex), ...points.slice(0, startIndex)]
}

const removeConsecutiveDuplicatePoints = (points: Xy[]): Xy[] => {
  const dedupedPoints: Xy[] = []

  for (const point of points) {
    const lastPoint = dedupedPoints[dedupedPoints.length - 1]
    if (lastPoint?.x === point.x && lastPoint.y === point.y) {
      continue
    }
    dedupedPoints.push(point)
  }

  return dedupedPoints
}

const removeRepeatedClosingPoint = (points: Xy[]): Xy[] => {
  const dedupedPoints = [...points]

  const firstPoint = dedupedPoints[0]
  const lastPoint = dedupedPoints[dedupedPoints.length - 1]
  if (
    firstPoint &&
    lastPoint &&
    dedupedPoints.length > 1 &&
    firstPoint.x === lastPoint.x &&
    firstPoint.y === lastPoint.y
  ) {
    dedupedPoints.pop()
  }

  return dedupedPoints
}

const getRectRingPoints = (
  pour: PcbCopperPourRect,
  c2kMatPcb: Matrix,
): Xy[] => {
  const ccwRotationDegrees = pour.rotation ?? 0
  const cornerTransform = compose(
    translate(pour.center.x, pour.center.y),
    rotate((ccwRotationDegrees * Math.PI) / 180),
  )
  const halfWidth = pour.width / 2
  const halfHeight = pour.height / 2

  const corners = [
    { x: -halfWidth, y: -halfHeight },
    { x: halfWidth, y: -halfHeight },
    { x: halfWidth, y: halfHeight },
    { x: -halfWidth, y: halfHeight },
  ].map((corner) => applyToPoint(cornerTransform, corner))

  return convertPointsToKicadXy(corners, c2kMatPcb)
}

const getPolygonRingPoints = (
  pour: PcbCopperPourPolygon,
  c2kMatPcb: Matrix,
): Xy[] =>
  removeRepeatedClosingPoint(
    removeConsecutiveDuplicatePoints(
      rotateRingToStartAtTopRight(
        convertPointsToKicadXy(pour.points, c2kMatPcb),
      ),
    ),
  )

const getBrepZoneRings = (
  pour: PcbCopperPourBRep,
  c2kMatPcb: Matrix,
): [outerRing: Xy[], innerRings: Xy[][]] => [
  removeRepeatedClosingPoint(
    removeConsecutiveDuplicatePoints(
      rotateRingToStartAtTopRight(
        convertPointsToKicadXy(pour.brep_shape.outer_ring.vertices, c2kMatPcb),
      ),
    ),
  ),
  pour.brep_shape.inner_rings
    .map((ring) =>
      removeRepeatedClosingPoint(
        removeConsecutiveDuplicatePoints(
          rotateRingToStartAtTopRight(
            convertPointsToKicadXy(ring.vertices, c2kMatPcb),
          ),
        ),
      ),
    )
    .filter((ringPoints) => ringPoints.length >= 3),
]

const getCopperPourZoneRings = (
  pour: PcbCopperPour,
  c2kMatPcb: Matrix,
): [outerRing: Xy[], innerRings: Xy[][]] => {
  switch (pour.shape) {
    case "rect":
      return [
        removeRepeatedClosingPoint(
          removeConsecutiveDuplicatePoints(
            rotateRingToStartAtTopRight(getRectRingPoints(pour, c2kMatPcb)),
          ),
        ),
        [],
      ]

    case "polygon":
      return [getPolygonRingPoints(pour, c2kMatPcb), []]

    case "brep":
      return getBrepZoneRings(pour, c2kMatPcb)
  }
}

const createZonePolygons = (
  outerRing: Xy[],
  innerRings: Xy[][],
): ZonePolygon[] => {
  const polygons: ZonePolygon[] = []

  if (outerRing.length >= 3) {
    polygons.push(new ZonePolygon(new Pts(outerRing)))
  }

  for (const innerRing of innerRings) {
    if (innerRing.length < 3) continue
    polygons.push(new ZonePolygon(new Pts(innerRing)))
  }

  return polygons
}

const winding = (ring: Xy[]) =>
  Math.sign(
    ring.reduce((sum, a, i) => {
      const b = ring[(i + 1) % ring.length]!
      return sum + a.x * b.y - b.x * a.y
    }, 0),
  )

// KiCad treats separate filled polygons as separate islands. Walk each
// cutout in the opposite direction, retracing the bridge back to the fill.
const getFilledContour = (outer: Xy[], holes: Xy[][]): Xy[] => {
  if (!holes.length) return outer
  let contour = outer
  const direction = winding(outer)
  const ordered = holes.map((hole) => {
    const ring = winding(hole) === direction ? [...hole].reverse() : hole
    const left = ring.reduce((a, b) =>
      b.x < a.x || (b.x === a.x && b.y < a.y) ? b : a,
    )
    const start = ring.indexOf(left)
    return [...ring.slice(start), ...ring.slice(0, start), left]
  })
  ordered.sort((a, b) => a[0]!.x - b[0]!.x)

  // The nearest crossing to the left can lie on an earlier cutout.
  // Processing left to right keeps bridges clear of unvisited holes.
  for (const ring of ordered) {
    const { x, y } = ring[0]!
    let edge = -1
    let hit = -Infinity
    for (let i = 0; i < contour.length; i++) {
      const a = contour[i]!
      const b = contour[(i + 1) % contour.length]!
      if (y < Math.min(a.y, b.y) || y >= Math.max(a.y, b.y)) continue
      const crossing = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)
      if (crossing <= x && crossing > hit) {
        hit = crossing
        edge = i
      }
    }
    if (edge < 0) throw new Error("Copper pour cutout outside the fill")
    const bridge = new Xy(hit, y)
    contour = contour
      .slice(0, edge + 1)
      .concat(bridge, ring, bridge, contour.slice(edge + 1))
  }
  return removeConsecutiveDuplicatePoints(contour)
}

export class AddCopperPoursStage extends ConverterStage<CircuitJson, KicadPcb> {
  override _step(): void {
    const { kicadPcb, c2kMatPcb } = this.ctx

    if (!kicadPcb) {
      throw new Error("KicadPcb instance not initialized in context")
    }

    if (!c2kMatPcb) {
      throw new Error("PCB transformation matrix not initialized in context")
    }

    const copperPours = getCopperPours(this.input)

    for (const pour of copperPours) {
      const [outerRing, innerRings] = getCopperPourZoneRings(pour, c2kMatPcb)
      if (outerRing.length < 3) continue

      const netInfo = getCopperPourNetInfo(pour, this.ctx)
      const kicadLayer = getKicadLayer(pour.layer)

      const zone = new Zone({
        net: netInfo?.id ?? 0,
        netName: netInfo?.name ?? "",
        layer: kicadLayer,
        uuid: generateDeterministicUuid(`zone:${pour.pcb_copper_pour_id}`),
        hatch: new ZoneHatch("edge", 0.5),
        connectPads: new ZoneConnectPads({ enabled: true, clearance: 0.15 }),
        minThickness: 0.25,
        filledAreasThickness: false,
        fill: new ZoneFill({
          filled: true,
          thermalGap: 0.5,
          thermalBridgeWidth: 0.5,
          islandRemovalMode: 0,
        }),
        polygons: createZonePolygons(outerRing, innerRings),
        filledPolygons: [
          new ZoneFilledPolygon({
            layer: new Layer([kicadLayer]),
            pts: new Pts(getFilledContour(outerRing, innerRings)),
          }),
        ],
      })

      const zones = kicadPcb.zones
      zones.push(zone)
      kicadPcb.zones = zones
    }

    this.finished = true
  }

  override getOutput(): KicadPcb {
    return this.ctx.kicadPcb!
  }
}
