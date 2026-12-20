import type { SymbolEntry } from "../../types"

/**
 * Rename a KiCad symbol entry to use a new name.
 * Updates child symbol units (subSymbols) to match the new name.
 */
export function renameKicadSymbol(params: {
  kicadSymbol: SymbolEntry
  newKicadSymbolName: string
}): SymbolEntry {
  const { kicadSymbol, newKicadSymbolName } = params
  const symbol = kicadSymbol.symbol
  const oldName = symbol.libraryId

  // Update main symbol name
  symbol.libraryId = newKicadSymbolName

  // Update child symbol unit names (e.g., "OldName_0_1" -> "NewName_0_1")
  if (oldName && symbol.subSymbols) {
    const stripLibraryPrefix = (name: string) => {
      const colonIndex = name.indexOf(":")
      return colonIndex !== -1 ? name.slice(colonIndex + 1) : name
    }
    const oldBaseName = stripLibraryPrefix(oldName)
    const newBaseName = stripLibraryPrefix(newKicadSymbolName)

    for (const subSymbol of symbol.subSymbols) {
      const subId = subSymbol.libraryId
      if (!subId) continue
      if (subId === oldName || subId.startsWith(`${oldName}_`)) {
        const suffix = subId.slice(oldName.length)
        subSymbol.libraryId = newKicadSymbolName + suffix
      } else if (subId === oldBaseName || subId.startsWith(`${oldBaseName}_`)) {
        const suffix = subId.slice(oldBaseName.length)
        subSymbol.libraryId = newBaseName + suffix
      }
    }
  }

  return { symbolName: newKicadSymbolName, symbol }
}
