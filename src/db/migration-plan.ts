const usage = 'Usage: pnpm db:migrate [--to <migration-file>]'

export function parseMigrationTarget(args: string[]) {
  if (args.length === 0) {
    return undefined
  }

  if (args.length === 2 && args[0] === '--to' && args[1]) {
    return args[1]
  }

  throw new Error(usage)
}

export function planMigrations(
  files: string[],
  appliedVersions: ReadonlySet<string>,
  target?: string
) {
  let eligibleFiles = files

  if (target) {
    const targetIndex = files.indexOf(target)

    if (targetIndex === -1) {
      throw new Error(`Unknown migration target: ${target}`)
    }

    eligibleFiles = files.slice(0, targetIndex + 1)
  }

  return eligibleFiles.filter((file) => !appliedVersions.has(file))
}
