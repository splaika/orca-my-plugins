/**
 * A segment of tasks, each with its box.
 *
 * @module
 */
import { Box, Markdown, Stack, Text } from 'orca'
import type { Segment, TaskStatus } from '../../markdown/types'
import { TASK_BOX_WIDTH } from './layout'

/** The box each task status shows. */
const TASK_BOXES: Record<TaskStatus, string> = { todo: '⬜', done: '✅', cancelled: '❌', doing: '🔄' }

/**
 * Tasks a line each: the box in a column as wide as a list bullet's, the text beside it, nested
 * tasks one column further in. Done and cancelled tasks are struck through, as Obsidian shows them.
 */
export function TasksView(segment: Extract<Segment, { kind: 'tasks' }>) {
  return (
    <Stack gap="xs">
      {segment.items.map((task) => (
        <Box direction="row" align="start">
          {task.level ? <Box width={task.level * TASK_BOX_WIDTH} shrink={false} /> : null}
          <Box width={TASK_BOX_WIDTH} shrink={false} align="center">
            <Text>{TASK_BOXES[task.status]}</Text>
          </Box>
          <Box grow>
            <Markdown content={task.status === 'done' || task.status === 'cancelled' ? `~~${task.text}~~` : task.text} />
          </Box>
        </Box>
      ))}
    </Stack>
  )
}
