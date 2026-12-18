import type {
  CircuitJson,
  SourceComponentBase,
  SourceGroup,
  SourceNet,
  SourcePort,
  SourceTrace,
} from "circuit-json"

export interface NetKeyEntry {
  connectivityKey: string
  netName: string
  subcircuitId?: string
  subcircuitIds: Set<string>
  boardId?: string
  isFromSourceNet: boolean
}

export interface UnifiedNetGroup {
  canonical: NetKeyEntry
  memberKeys: string[]
}

const buildSubcircuitDepthMap = (
  sourceGroups: SourceGroup[],
): Map<string, number> => {
  const groupById = new Map<string, SourceGroup>()
  const groupBySubcircuitId = new Map<string, SourceGroup>()

  for (const group of sourceGroups) {
    groupById.set(group.source_group_id, group)
    if (!group.subcircuit_id) continue
    const existing = groupBySubcircuitId.get(group.subcircuit_id)
    if (
      !existing ||
      (group.is_subcircuit && !existing.is_subcircuit) ||
      group.subcircuit_id === `subcircuit_${group.source_group_id}`
    ) {
      groupBySubcircuitId.set(group.subcircuit_id, group)
    }
  }

  const getParentSubcircuitId = (subcircuitId: string): string | undefined => {
    const group = groupBySubcircuitId.get(subcircuitId)
    if (!group) return undefined
    if (
      group.parent_subcircuit_id &&
      group.parent_subcircuit_id !== subcircuitId
    ) {
      return group.parent_subcircuit_id
    }

    const visitedGroupIds = new Set<string>([group.source_group_id])
    let parentGroupId = group.parent_source_group_id
    while (parentGroupId && !visitedGroupIds.has(parentGroupId)) {
      visitedGroupIds.add(parentGroupId)
      const parentGroup = groupById.get(parentGroupId)
      if (!parentGroup) return undefined
      if (
        parentGroup.subcircuit_id &&
        parentGroup.subcircuit_id !== subcircuitId
      ) {
        return parentGroup.subcircuit_id
      }
      parentGroupId = parentGroup.parent_source_group_id
    }

    return undefined
  }

  const depthBySubcircuitId = new Map<string, number>()
  for (const subcircuitId of groupBySubcircuitId.keys()) {
    let depth = 0
    let current = getParentSubcircuitId(subcircuitId)
    const visited = new Set<string>([subcircuitId])
    while (current && !visited.has(current)) {
      visited.add(current)
      depth += 1
      current = getParentSubcircuitId(current)
    }
    depthBySubcircuitId.set(subcircuitId, depth)
  }

  return depthBySubcircuitId
}

const getOwnerSubcircuitId = (
  entry: NetKeyEntry,
  subcircuitDepthById: Map<string, number>,
): string | undefined => {
  let ownerSubcircuitId: string | undefined
  let ownerDepth = Number.POSITIVE_INFINITY

  for (const subcircuitId of entry.subcircuitIds) {
    const depth =
      subcircuitDepthById.get(subcircuitId) ?? Number.POSITIVE_INFINITY
    if (
      !ownerSubcircuitId ||
      depth < ownerDepth ||
      (depth === ownerDepth &&
        subcircuitId.localeCompare(ownerSubcircuitId) < 0)
    ) {
      ownerSubcircuitId = subcircuitId
      ownerDepth = depth
    }
  }

  return ownerSubcircuitId ?? entry.subcircuitId
}

const canUnifyAcrossSubcircuits = ({
  entryA,
  entryB,
  ownerSubcircuitByKey,
}: {
  entryA: NetKeyEntry
  entryB: NetKeyEntry
  ownerSubcircuitByKey: Map<string, string | undefined>
}): boolean => {
  const ownerA = ownerSubcircuitByKey.get(entryA.connectivityKey)
  const ownerB = ownerSubcircuitByKey.get(entryB.connectivityKey)
  return Boolean(
    ownerA && ownerB && ownerA !== ownerB && entryA.boardId === entryB.boardId,
  )
}

/**
 * Unifies connectivity keys belonging to distinct subcircuits when bridged by
 * shared ports, traces, or internal component connections on the same board.
 * Distinct connectivity keys within the same subcircuit are intentionally not
 * merged so genuine net conflicts still surface during footprint export.
 */
export const unifyCrossSubcircuitNetKeys = ({
  circuitJson,
  netEntryByKey,
  sourceGroups,
  sourceNetsById,
  sourceTraces,
  sourcePorts,
  sourceComponents,
}: {
  circuitJson: CircuitJson
  netEntryByKey: Map<string, NetKeyEntry>
  sourceGroups: SourceGroup[]
  sourceNetsById: Map<string, SourceNet>
  sourceTraces: SourceTrace[]
  sourcePorts: SourcePort[]
  sourceComponents: SourceComponentBase[]
}): UnifiedNetGroup[] => {
  const subcircuitDepthById = buildSubcircuitDepthMap(sourceGroups)
  const ownerSubcircuitByKey = new Map<string, string | undefined>()
  const parent = new Map<string, string>()
  for (const [key, entry] of netEntryByKey.entries()) {
    parent.set(key, key)
    ownerSubcircuitByKey.set(
      key,
      getOwnerSubcircuitId(entry, subcircuitDepthById),
    )
  }

  const find = (key: string): string => {
    let root = key
    while (parent.get(root) !== root) {
      root = parent.get(root)!
    }
    let current = key
    while (current !== root) {
      const next = parent.get(current)!
      parent.set(current, root)
      current = next
    }
    return root
  }

  const union = (keyA: string, keyB: string): void => {
    const rootA = find(keyA)
    const rootB = find(keyB)
    if (rootA !== rootB) {
      parent.set(rootB, rootA)
    }
  }

  const unifyKeyGroup = (rawKeys: Iterable<string>): void => {
    const keys: string[] = []
    const seen = new Set<string>()
    for (const key of rawKeys) {
      if (!seen.has(key) && netEntryByKey.has(key)) {
        seen.add(key)
        keys.push(key)
      }
    }
    if (keys.length < 2) return

    for (let i = 0; i < keys.length; i++) {
      const entryI = netEntryByKey.get(keys[i]!)!
      for (let j = i + 1; j < keys.length; j++) {
        const entryJ = netEntryByKey.get(keys[j]!)!
        if (
          canUnifyAcrossSubcircuits({
            entryA: entryI,
            entryB: entryJ,
            ownerSubcircuitByKey,
          })
        ) {
          union(keys[i]!, keys[j]!)
        }
      }
    }
  }

  const keysByPortId = new Map<string, string[]>()
  const addKeyToPort = (portId: string, key: string): void => {
    if (!netEntryByKey.has(key)) return
    const existing = keysByPortId.get(portId)
    if (existing) {
      existing.push(key)
    } else {
      keysByPortId.set(portId, [key])
    }
  }

  const traceKeysByTrace: string[][] = []
  for (const sourceTrace of sourceTraces) {
    const traceKeys: string[] = []
    if (sourceTrace.subcircuit_connectivity_map_key) {
      traceKeys.push(sourceTrace.subcircuit_connectivity_map_key)
    }
    for (const sourceNetId of sourceTrace.connected_source_net_ids ?? []) {
      const connectedNet = sourceNetsById.get(sourceNetId)
      const netKey =
        connectedNet?.subcircuit_connectivity_map_key ||
        connectedNet?.source_net_id
      if (netKey) {
        traceKeys.push(netKey)
      }
    }
    traceKeysByTrace.push(traceKeys)

    unifyKeyGroup(traceKeys)
    for (const portId of sourceTrace.connected_source_port_ids ?? []) {
      for (const key of traceKeys) {
        addKeyToPort(portId, key)
      }
    }
  }

  for (const sourcePort of sourcePorts) {
    if (sourcePort.subcircuit_connectivity_map_key) {
      addKeyToPort(
        sourcePort.source_port_id,
        sourcePort.subcircuit_connectivity_map_key,
      )
    }
  }

  for (const portKeys of keysByPortId.values()) {
    unifyKeyGroup(portKeys)
  }

  for (let i = 0; i < sourceTraces.length; i++) {
    const sourceTrace = sourceTraces[i]!
    const connectedKeys = [...traceKeysByTrace[i]!]
    for (const portId of sourceTrace.connected_source_port_ids ?? []) {
      const portKeys = keysByPortId.get(portId)
      if (portKeys) {
        connectedKeys.push(...portKeys)
      }
    }
    unifyKeyGroup(connectedKeys)
  }

  for (const sourceComponent of sourceComponents) {
    for (const portGroup of sourceComponent.internally_connected_source_port_ids ??
      []) {
      const groupKeys: string[] = []
      for (const portId of portGroup) {
        const portKeys = keysByPortId.get(portId)
        if (portKeys) {
          groupKeys.push(...portKeys)
        }
      }
      unifyKeyGroup(groupKeys)
    }
  }

  for (const element of circuitJson) {
    if (element.type !== "source_component_internal_connection") continue
    const groupKeys: string[] = []
    for (const portId of element.source_port_ids ?? []) {
      const portKeys = keysByPortId.get(portId)
      if (portKeys) {
        groupKeys.push(...portKeys)
      }
    }
    unifyKeyGroup(groupKeys)
  }

  const membersByRoot = new Map<string, NetKeyEntry[]>()
  for (const [key, entry] of netEntryByKey.entries()) {
    const root = find(key)
    const members = membersByRoot.get(root)
    if (members) {
      members.push(entry)
    } else {
      membersByRoot.set(root, [entry])
    }
  }

  const compareCanonicalEntries = (a: NetKeyEntry, b: NetKeyEntry): number => {
    if (a.isFromSourceNet !== b.isFromSourceNet) {
      return a.isFromSourceNet ? -1 : 1
    }
    const depthA = a.subcircuitId
      ? (subcircuitDepthById.get(a.subcircuitId) ?? Number.POSITIVE_INFINITY)
      : Number.POSITIVE_INFINITY
    const depthB = b.subcircuitId
      ? (subcircuitDepthById.get(b.subcircuitId) ?? Number.POSITIVE_INFINITY)
      : Number.POSITIVE_INFINITY
    if (depthA !== depthB) {
      return depthA - depthB
    }
    return a.connectivityKey.localeCompare(b.connectivityKey)
  }

  const groups: UnifiedNetGroup[] = []
  for (const members of membersByRoot.values()) {
    members.sort(compareCanonicalEntries)
    groups.push({
      canonical: members[0]!,
      memberKeys: members.map((member) => member.connectivityKey),
    })
  }

  groups.sort((a, b) =>
    a.canonical.connectivityKey.localeCompare(b.canonical.connectivityKey),
  )

  return groups
}
