/**
 * The sidebar panel's shell: the head, the band of views and the open one.
 *
 * The head holds back and forward, the vault and its actions. Each view is a file of
 * src/panel/views/, what they do is in src/panel/actions/, and what they know in src/panel/state.ts.
 * Orca strips the types and compiles the JSX on load. Every text comes from src/panel/i18n.ts, in
 * Orca's language.
 *
 * @module
 */
import { Box, Button, Callout, IconButton, plugin, read, Row, Select, Separator, set, Spinner, Stack, Text, Toolbar, type PanelContext } from 'orca'
import { showView, toggleView } from './actions/navigation'
import { openInObsidian, walkTrail } from './actions/note'
import { bindPanel, followDisk, reload, retryNow, start, switchVault } from './actions/vaults'
import { folderName, guarded, note, problem, steps, stepsAt, text, toTop, tree, truncated, vault, vaults, vaultsLoaded, view, type View } from './state'
import { countNotes, NotesView } from './views/notes'
import { ReadingView } from './views/reading'
import { SearchView } from './views/search'
import { VaultsView } from './views/vaults'

/**
 * Runs once before the first render: the vault list, the tree and the note open last time, and
 * from then on the worker's word that the vault changed on disk.
 */
export function setup(ctx: PanelContext): void {
  bindPanel(ctx.signal)
  ctx.subscriptions.push(
    plugin.on('notes.changed', ({ vault: changed }) => {
      if (changed === read(vault)) void guarded(followDisk)
    })
  )
  void guarded(start)
}

/** One segment of the views band: a button as wide as its share, raised when its view is the open one. */
function Segment(value: View, label: string, current: View, disabled: boolean = false) {
  return (
    <Box grow align="stretch" minWidth={0}>
      <Button variant={current === value ? 'solid' : 'ghost'} tone="neutral" size="xs" disabled={disabled} onPress={() => showView(value)}>{label}</Button>
    </Box>
  )
}

export default function Panel() {
  const current = read(view)
  const list = read(vaults)
  const open = read(note)
  // Coming back to the panel reads the vault list again: wait for it rather than flash the
  // add-a-vault page.
  if (!read(vaultsLoaded)) {
    if (!read(problem)) return <Spinner label={text('readingVault')} />
    return (
      <Stack gap="sm">
        <Callout tone="danger" title={text('errorTitle')}>{read(problem)}</Callout>
        <Row>
          <Button icon="refresh" variant="outline" onPress={retryNow}>{text('retry')}</Button>
        </Row>
      </Stack>
    )
  }
  // Until there is a vault, the only thing to do is add one: no toolbar to distract from it.
  if (list.length === 0) {
    return (
      <Stack gap="sm">
        {read(problem) ? <Callout tone="danger" title={text('errorTitle')}>{read(problem)}</Callout> : null}
        {VaultsView()}
      </Stack>
    )
  }
  const items = read(tree)
  const count = items ? countNotes(items) : 0
  return (
    // The head stays put and what is below it scrolls on its own, so "back to top" is always at hand.
    <Box height="100%" gap="sm">
      {/* The head, as Orca's own sidebars have it: back and forward, the vault and what it holds, the actions on the right. */}
      <Box direction="row" align="center" gap="xs">
        <Toolbar label={text('history')} gap="none">
          <Button variant="ghost" size="xs" tooltip={text('back')} disabled={read(stepsAt) <= 0} onPress={() => guarded(() => walkTrail(-1))}>←</Button>
          <Button variant="ghost" size="xs" tooltip={text('forward')} disabled={read(stepsAt) >= read(steps).length - 1} onPress={() => guarded(() => walkTrail(1))}>→</Button>
          <Button variant="ghost" size="xs" tooltip={text('toTop')} onPress={() => set(toTop, read(toTop) + 1)}>↑</Button>
        </Toolbar>
        <Box grow minWidth={0}>
          <Stack gap="none">
            <Text weight="semibold" truncate>{folderName(read(vault))}</Text>
            <Text muted size="xs" truncate>{items ? text('noteCount', { count: read(truncated) ? `${count}+` : count }) : text('readingVault')}</Text>
          </Stack>
        </Box>
        <Toolbar label={text('actions')} gap="none">
          {list.length > 1 ? (
            <Select label={text('vaultSelect')} labelHidden value={read(vault)} options={list.map((path) => ({ value: path, label: folderName(path) }))} onChange={(path) => guarded(() => switchVault(path))} />
          ) : null}
          <IconButton icon="open-external" label={text('openInObsidian')} tooltip={text('openInObsidian')} variant="ghost" size="xs" disabled={!open} onPress={() => guarded(() => openInObsidian(open ? open.path : ''))} />
          <IconButton icon="refresh" label={text('reload')} tooltip={text('reload')} variant="ghost" size="xs" disabled={!read(vault)} onPress={() => guarded(() => reload(open))} />
          <IconButton icon="settings" label={text('vaultsButton')} tooltip={text('vaultsButton')} variant={current === 'vaults' ? 'solid' : 'ghost'} size="xs" onPress={() => toggleView('vaults')} />
        </Toolbar>
      </Box>
      <Separator />
      <Box key={`body-${read(toTop)}`} grow minHeight={0} scroll="y" gap="sm">
        {read(problem) ? <Callout tone="danger" title={text('errorTitle')}>{read(problem)}</Callout> : null}
        {current === 'vaults' ? (
          VaultsView()
        ) : (
          <Stack gap="sm">
            {/* The views as Orca's own sidebars switch theirs ("Names | Contents"): one band the whole width, a segment each, the open one raised. */}
            <Box direction="row" gap="xs" padding="xs" radius="md" border>
              {Segment('notes', text('treeButton'), current)}
              {Segment('search', text('searchButton'), current)}
              {Segment('reading', text('noteButton'), current, !open)}
            </Box>
            {current === 'search' ? SearchView() : current === 'notes' ? NotesView() : ReadingView()}
          </Stack>
        )}
      </Box>
    </Box>
  )
}
