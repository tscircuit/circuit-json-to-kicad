import { createBoardOwnerMap, getElementId } from "@tscircuit/circuit-json-util"
import type { CircuitJson, SourceNet } from "circuit-json"
import { getFullConnectivityMapFromCircuitJson } from "circuit-json-to-connectivity-map"
import type { KicadPcb } from "kicadts"
import { PcbNet } from "kicadts"
import { ConverterStage, type PcbNetInfo } from "../../types"
import { resolveKicadPcbNetName } from "../utils/resolveKicadPcbNetName"
import {
  type NetKeyEntry,
  unifyCrossSubcircuitNetKeys,
} from "./utils/unifyCrossSubcircuitNetKeys"

/**
 * Adds nets to the PCB from circuit JSON connections
 */
export class AddNetsStage extends ConverterStage<CircuitJson, KicadPcb> {
  override _step(): void {
    const { kicadPcb } = this.ctx

    if (!kicadPcb) {
      throw new Error("KicadPcb instance not initialized in context")
    }

    const pcbNetMap = new Map<string, PcbNetInfo>()
    this.ctx.pcbNetMap = pcbNetMap

    const netEntryByKey = new Map<string, NetKeyEntry>()
    const sourceNetsById = new Map<string, SourceNet>()
    const boardOwnerMap =
      this.ctx.db.pcb_board.list().length > 1
        ? createBoardOwnerMap(this.input)
        : undefined

    const sourceNets = this.ctx.db.source_net?.list() ?? []
    for (const sourceNet of sourceNets) {
      sourceNetsById.set(sourceNet.source_net_id, sourceNet)
      const connectivityKey =
        sourceNet.subcircuit_connectivity_map_key || sourceNet.source_net_id
      if (!connectivityKey) continue

      const boardId = boardOwnerMap?.get(
        sourceNet.subcircuit_id ?? "",
      )?.pcb_board_id
      const netName = resolveKicadPcbNetName({
        candidateName: sourceNet.name || sourceNet.source_net_id,
        connectivityKey,
        boardId,
      })

      const existingEntry = netEntryByKey.get(connectivityKey)
      const subcircuitIds = existingEntry?.subcircuitIds ?? new Set<string>()
      if (sourceNet.subcircuit_id) {
        subcircuitIds.add(sourceNet.subcircuit_id)
      }

      netEntryByKey.set(connectivityKey, {
        connectivityKey,
        netName,
        subcircuitId: sourceNet.subcircuit_id,
        subcircuitIds,
        boardId,
        isFromSourceNet: true,
      })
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

      const existingEntry = netEntryByKey.get(connectivityKey)
      if (existingEntry) {
        if (sourceTrace.subcircuit_id) {
          existingEntry.subcircuitIds.add(sourceTrace.subcircuit_id)
        }
      } else {
        const boardId = boardOwnerMap?.get(
          sourceTrace.subcircuit_id ?? "",
        )?.pcb_board_id
        const netName = resolveKicadPcbNetName({
          candidateName:
            sourceTrace.display_name || sourceTrace.source_trace_id,
          connectivityKey,
          boardId,
        })
        const subcircuitIds = new Set<string>()
        if (sourceTrace.subcircuit_id) {
          subcircuitIds.add(sourceTrace.subcircuit_id)
        }

        netEntryByKey.set(connectivityKey, {
          connectivityKey,
          netName,
          subcircuitId: sourceTrace.subcircuit_id,
          subcircuitIds,
          boardId,
          isFromSourceNet: false,
        })
      }
    }

    const unifiedGroups = unifyCrossSubcircuitNetKeys({
      circuitJson: this.input,
      netEntryByKey,
      sourceGroups: this.ctx.db.source_group?.list() ?? [],
      sourceNetsById,
      sourceTraces,
      sourcePorts: this.ctx.db.source_port?.list() ?? [],
      sourceComponents: this.ctx.db.source_component?.list() ?? [],
    })

    const nets = [new PcbNet(0, "")]
    const addNet = (key: string, name: string): PcbNetInfo => {
      const netInfo = { id: nets.length, name }
      nets.push(new PcbNet(netInfo.id, name))
      pcbNetMap.set(key, netInfo)
      return netInfo
    }

    for (const group of unifiedGroups) {
      const netInfo = addNet(
        group.canonical.connectivityKey,
        group.canonical.netName,
      )
      for (const memberKey of group.memberKeys) {
        pcbNetMap.set(memberKey, netInfo)
      }
    }

    // Index the existing KiCad nets by Circuit JSON element ID as well.
    const connectivityMap = getFullConnectivityMapFromCircuitJson(this.input)
    const netByConnection = new Map<string, PcbNetInfo>()
    for (const element of this.input) {
      const connectivityKey =
        ("subcircuit_connectivity_map_key" in element &&
          element.subcircuit_connectivity_map_key) ||
        (element.type === "source_net" ? element.source_net_id : undefined)
      if (!connectivityKey) continue
      const netInfo = pcbNetMap.get(connectivityKey)
      if (!netInfo) continue

      const elementId = getElementId(element)
      pcbNetMap.set(elementId, netInfo)
      const connection = connectivityMap.getNetConnectedToId(elementId)
      if (connection && !netByConnection.has(connection)) {
        netByConnection.set(connection, netInfo)
      }
    }
    // Allocate one fallback net per unassigned source-trace connection.
    const sortedSourceTraces = [...sourceTraces].sort((a, b) =>
      a.source_trace_id.localeCompare(b.source_trace_id),
    )
    for (const trace of sortedSourceTraces) {
      if (
        !trace.connected_source_port_ids?.length &&
        !trace.connected_source_net_ids?.length
      ) {
        continue
      }

      const key = trace.source_trace_id
      const connection = connectivityMap.getNetConnectedToId(key)
      if (!connection || netByConnection.has(connection)) continue

      const name = resolveKicadPcbNetName({
        candidateName: key,
        connectivityKey: key,
        boardId: boardOwnerMap?.get(trace.subcircuit_id ?? "")?.pcb_board_id,
      })
      netByConnection.set(connection, addNet(key, name))
    }

    for (const [elementId, connection] of Object.entries(
      connectivityMap.idToNetMap,
    )) {
      const netInfo = netByConnection.get(connection)
      if (netInfo && !pcbNetMap.has(elementId)) {
        pcbNetMap.set(elementId, netInfo)
      }
    }

    kicadPcb.nets = nets

    this.finished = true
  }

  override getOutput(): KicadPcb {
    return this.ctx.kicadPcb!
  }
}
