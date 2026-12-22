import type { DemoLayout, DemoScenario } from '@/lib/demos/types'

/**
 * A run worked out in advance. `steps` are the main-flow nodes in the order
 * n8n runs them (depth first, branch by branch); `travelled` indexes into
 * `layout.edges` each connection the run passes along.
 */
export type Plan = {
  steps: string[]
  travelled: Set<number>
}

export function plan(layout: DemoLayout, scenario: DemoScenario): Plan {
  const steps: string[] = []
  const travelled = new Set<number>()
  const targets = new Set(layout.edges.filter(e => e.kind === 'main').map(e => e.to))

  const starts = scenario.start
    ? scenario.start.flatMap(name => layout.nodes.filter(n => n.name === name))
    : layout.nodes.filter(n => n.shape === 'trigger' && !targets.has(n.name) && n.name in scenario.output)

  const visit = (name: string) => {
    if (steps.includes(name)) return
    steps.push(name)

    // Branching nodes take the scenario's output(s), in order: a loop runs
    // its items first, then leaves by "done". Everything else takes its first.
    const chosen = [scenario.branch?.[name] ?? 0].flat()

    chosen.forEach(output =>
      layout.edges.forEach((edge, index) => {
        if (edge.from !== name || edge.kind !== 'main' || edge.output !== output) return

        // A scenario ends where its data does: a node it has no output for never ran.
        if (!(edge.to in scenario.output)) return
        travelled.add(index)
        visit(edge.to)
      })
    )
  }

  starts.forEach(start => visit(start.name))

  return { steps, travelled }
}
