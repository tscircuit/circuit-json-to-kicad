import { createBoardOwnerMap, getElementId } from "@tscircuit/circuit-json-util"
import type { CircuitJson } from "circuit-json"
import { getFullConnectivityMapFromCircuitJson } from "circuit-json-to-connectivity-map"
import type { KicadPcb } from "kicadts"
import { PcbNet } from "kicadts"
import { ConverterStage, type PcbNetInfo } from "../../types"
import { resolveKicadPcbNetName } from "../utils/resolveKicadPcbNetName"

/**
 * Adds nets to the PCB from circuit JSON connections
 */
export class AddNetsStage extends ConverterStage<CircuitJson, KicadPcb> {
  override _step(): void {
    const { kicadPcb } = this.ctx

    if (!kicadPcb) {
      throw new Error("KicadPcb instance not initialized in context")
    }

    // Initialize the net map in context if it doesn't exist
    this.ctx.pcbNetMap = new Map()

    const netNameByKey = new Map<string, string>()
    const boardOwnerMap =
      this.ctx.db.pcb_board.list().length > 1
        ? createBoardOwnerMap(this.input)
        : undefined

    const sourceNets = this.ctx.db.source_net?.list() ?? []
    for (const sourceNet of sourceNets) {
      const connectivityKey =
        sourceNet.subcircuit_connectivity_map_key || sourceNet.source_net_id
      if (!connectivityKey) continue

      const netName = resolveKicadPcbNetName({
        candidateName: sourceNet.name || sourceNet.source_net_id,
        connectivityKey,
        boardId: boardOwnerMap?.get(sourceNet.subcircuit_id ?? "")
          ?.pcb_board_id,
      })

      netNameByKey.set(connectivityKey, netName)
    }

    const sourceTraces = this.ctx.db.source_trace?.list() ?? []
    for (const sourceTrace of sourceTraces) {
      let connectivityKey = sourceTrace.subcircuit_connectivity_map_key

      if (!connectivityKey && sourceTrace.connected_source_net_ids?.length) {
        for (const sourceNetId of sourceTrace.connected_source_net_ids) {
          const connectedNet = this.ctx.db.source_net?.get(sourceNetId)
          if (
            connectedNet?.subcircuit_connectivity_map_key &&
            connectedNet.subcircuit_connectivity_map_key.length > 0
          ) {
            connectivityKey = connectedNet.subcircuit_connectivity_map_key
            break
          }
        }
      }

      if (!connectivityKey) continue

      if (!netNameByKey.has(connectivityKey)) {
        const netName = resolveKicadPcbNetName({
          candidateName:
            sourceTrace.display_name || sourceTrace.source_trace_id,
          connectivityKey,
          boardId: boardOwnerMap?.get(sourceTrace.subcircuit_id ?? "")
            ?.pcb_board_id,
        })

        netNameByKey.set(connectivityKey, netName)
      }
    }

    // Resolve the existing named/keyed nets to their declared connectivity
    // groups before synthesizing any missing nets. This avoids splitting a
    // source connection that already has a KiCad net.
    const connectivityMap = getFullConnectivityMapFromCircuitJson(this.input)
    const netKeyByElementId = new Map<string, string>()
    const netKeyByConnection = new Map<string, string>()
    for (const element of this.input) {
      const connectivityKey =
        ("subcircuit_connectivity_map_key" in element &&
          element.subcircuit_connectivity_map_key) ||
        (element.type === "source_net" ? element.source_net_id : undefined)
      if (!connectivityKey || !netNameByKey.has(connectivityKey)) continue

      const elementId = getElementId(element)
      netKeyByElementId.set(elementId, connectivityKey)
      const connection = connectivityMap.getNetConnectedToId(elementId)
      if (connection && !netKeyByConnection.has(connection)) {
        netKeyByConnection.set(connection, connectivityKey)
      }
    }

    // Source traces may describe an unrouted connection without a precomputed
    // connectivity key. Allocate exactly one net per such connected group,
    // rather than one net per trace (traces can share source ports).
    const sortedSourceTraces = [...sourceTraces].sort((a, b) =>
      a.source_trace_id.localeCompare(b.source_trace_id),
    )
    for (const sourceTrace of sortedSourceTraces) {
      if (
        !sourceTrace.connected_source_port_ids?.length &&
        !sourceTrace.connected_source_net_ids?.length
      ) {
        continue
      }
      const connection = connectivityMap.getNetConnectedToId(
        sourceTrace.source_trace_id,
      )
      if (!connection || netKeyByConnection.has(connection)) continue

      const connectivityKey = sourceTrace.source_trace_id
      netNameByKey.set(
        connectivityKey,
        resolveKicadPcbNetName({
          candidateName: sourceTrace.source_trace_id,
          connectivityKey,
          boardId: boardOwnerMap?.get(sourceTrace.subcircuit_id ?? "")
            ?.pcb_board_id,
        }),
      )
      netKeyByConnection.set(connection, connectivityKey)
    }

    const sortedEntries = Array.from(netNameByKey.entries()).sort((a, b) =>
      a[0].localeCompare(b[0]),
    )

    const nets: PcbNet[] = []
    nets.push(new PcbNet(0, ""))

    let netNumber = 1
    for (const [connectivityKey, netName] of sortedEntries) {
      const pcbNet = new PcbNet(netNumber, netName)
      nets.push(pcbNet)

      const netInfo: PcbNetInfo = { id: netNumber, name: netName }
      this.ctx.pcbNetMap.set(connectivityKey, netInfo)

      netNumber++
    }

    // Index explicit assignments and propagate resolved nets to every
    // connected Circuit JSON element (ports, pads, traces and vias).
    for (const [elementId, connectivityKey] of netKeyByElementId) {
      const netInfo = this.ctx.pcbNetMap.get(connectivityKey)
      if (netInfo) this.ctx.pcbNetMap.set(elementId, netInfo)
    }

    const netByConnection = new Map<string, PcbNetInfo>()
    for (const [connection, connectivityKey] of netKeyByConnection) {
      const netInfo = this.ctx.pcbNetMap.get(connectivityKey)
      if (netInfo) netByConnection.set(connection, netInfo)
    }
    for (const [elementId, connection] of Object.entries(
      connectivityMap.idToNetMap,
    )) {
      const netInfo = netByConnection.get(connection)
      if (netInfo && !this.ctx.pcbNetMap.has(elementId)) {
        this.ctx.pcbNetMap.set(elementId, netInfo)
      }
    }

    kicadPcb.nets = nets

    this.finished = true
  }

  override getOutput(): KicadPcb {
    return this.ctx.kicadPcb!
  }
}
