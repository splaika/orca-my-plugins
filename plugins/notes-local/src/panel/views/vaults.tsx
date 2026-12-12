/**
 * The vaults page: the vaults added, and how to add another.
 *
 * @module
 */
import { Box, Button, EmptyState, IconButton, Input, read, Row, Select, Separator, set, Stack, Text } from 'orca'
import { addVault, pickVault, removeVault, switchVault } from '../actions/vaults'
import { folderName, guarded, newVault, sectionStyle, text, vault, vaults, type SectionStyle } from '../state'
import { SectionHeader } from '../ui'

/** The add-a-vault block stays this wide on a wide panel, so the field is not a long thin bar. */
const ADD_VAULT_WIDTH = 420

/** Browse first, the pasted path as the alternative: one centered block of a readable width. */
function AddVault() {
  return (
    <Row justify="center">
      <Box width="100%" maxWidth={ADD_VAULT_WIDTH}>
        <Stack gap="md" align="stretch">
          {/* The whole width and neutral, as Orca's own sidebars draw their main action ("Stage All"). */}
          <Button icon="folder" variant="outline" onPress={() => guarded(pickVault)}>{text('browse')}</Button>
          <Row justify="center">
            <Text muted size="xs">{text('orPastePath')}</Text>
          </Row>
          <Row gap="xs" align="center">
            <Box grow>
              <Input label={text('folderPath')} labelHidden placeholder={text('folderPlaceholder')} value={read(newVault)} onChange={(value) => set(newVault, value)} onSubmit={() => guarded(addVault)} />
            </Box>
            <Button icon="add" variant="outline" disabled={!read(newVault).trim()} onPress={() => guarded(addVault)}>{text('add')}</Button>
          </Row>
        </Stack>
      </Box>
    </Row>
  )
}

/**
 * One vault: its name and path, then its buttons on the right. Not a ListItem: Orca draws a
 * ListItem's children under the text, and a pressable one cannot hold other controls.
 */
function VaultRow(path: string) {
  const current = path === read(vault)
  return (
    <Box direction="row" align="center" gap="sm" paddingX="sm" paddingY="xs" radius="md" background={current ? 'muted' : 'none'}>
      <Box grow>
        <Stack gap="none">
          <Text weight={current ? 'semibold' : 'regular'} truncate>{folderName(path)}</Text>
          <Text muted size="xs" truncate>{path}</Text>
        </Stack>
      </Box>
      {current ? null : (
        <IconButton icon="check" label={text('useVault', { name: folderName(path) })} tooltip={text('useVaultTooltip')} variant="ghost" size="sm" onPress={() => guarded(() => switchVault(path))} />
      )}
      <IconButton icon="delete" label={text('removeVault', { name: folderName(path) })} tooltip={text('removeVaultTooltip')} variant="ghost" size="sm" onPress={() => guarded(() => removeVault(path))} />
    </Box>
  )
}

export function VaultsView() {
  const list = read(vaults)
  if (list.length === 0) {
    return (
      <Stack gap="lg">
        <EmptyState icon="book" title={text('addVaultTitle')} description={text('addVaultDescription')} />
        {AddVault()}
      </Stack>
    )
  }
  return (
    <Stack gap="md">
      <Stack gap="xs">
        {SectionHeader(text('vaultsButton'), list.length)}
        {list.map(VaultRow)}
      </Stack>
      <Separator />
      <Stack gap="sm">
        {SectionHeader(text('addAnotherVault'))}
        {AddVault()}
      </Stack>
      <Separator />
      {/* How a note reads, for every vault. */}
      <Stack gap="xs">
        {SectionHeader(text('reading'))}
        <Box paddingX="sm">
          <Select
            label={text('sectionStyle')}
            value={read(sectionStyle)}
            options={[
              { value: 'tint', label: text('sectionTint') },
              { value: 'line', label: text('sectionLine') },
              { value: 'off', label: text('sectionOff') }
            ]}
            onChange={(value) => set(sectionStyle, value as SectionStyle)}
          />
        </Box>
      </Stack>
    </Stack>
  )
}
