import { atom, Badge, Button, Callout, Card, Checkbox, Collapsible, EmptyState, Heading, IconButton, Input, Link, List, ListItem, Markdown, plugin, RadioGroup, read, RelativeTime, Row, Select, Separator, set, shell, Skeleton, Spinner, Stack, Tab, Tabs, Text, Textarea, update, type OrcaNode, type PanelContext } from 'orca'
import type { ActionKind, BoardGroup, BoardRow, ConnectionView, OwnStep, PanelState, Preview, ProjectOffer, ProjectPart, ProjectTurn, ProjectView, ProjectWorkGroup, StartForm, StartInput, WorkAction, WorkQuestion, WorkRun, WorkStep, WorkView } from './contract.ts'

type View = { name: 'board' } | { name: 'work'; id: string } | { name: 'start' } | { name: 'project'; id: string }
type Notice = { tone: 'success' | 'danger'; text: string }

const noProject = 'none'
const ownWords = 'own-words'
const teamsChoice = 'team'
const agents = 'agents'
const myself = 'myself'
const longestMessage = 4000
const recentTurns = 3
const briefInFull = 360
const emptyStart: StartInput = { project: '', repository: '', team: '', agent: '', title: '', brief: '', here: false, mine: false, target: '', read: false }

const state = atom<PanelState | null>(null)
const view = atom<View>('view', { name: 'board' }, { persist: 'plugin' })
const asked = atom('asked', 0, { persist: 'plugin' })
const work = atom<WorkView | null>(null)
const project = atom<ProjectView | null>(null)
const projectTab = atom('talk')
const messages = atom<Record<string, string>>('messages', {}, { persist: 'plugin' })
const wholeTalk = atom('')
const cameFrom = atom<string>('from-project', '', { persist: 'plugin' })
const form = atom<StartForm | null>(null)
const draft = atom<StartInput>('draft', emptyStart, { persist: 'plugin' })
const texts = atom<Partial<Record<ActionKind, string>>>({})
const chosenOption = atom(ownWords)
const openAction = atom<ActionKind | null>(null)
const preview = atom<Preview | null>(null)
const busy = atom('')
const notice = atom<Notice | null>(null)
const address = atom<string | null>(null)
const extraAddress = atom<string | null>(null)
const emptyCredentials = { name: '', password: '' }
const signIn = atom<Record<string, typeof emptyCredentials>>({})
const credentialsFor = (server: string) => read(signIn)[server] ?? emptyCredentials
function takeCredentials(server: string) {
  const credentials = credentialsFor(server)
  update(signIn, all => ({ ...all, [server]: emptyCredentials }))
  return credentials
}

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

async function during(what: string, act: () => Promise<void>): Promise<void> {
  if (read(busy)) return
  set(busy, what)
  set(notice, null)
  try { await act() } catch (error) { set(notice, { tone: 'danger', text: messageOf(error) }) } finally { set(busy, '') }
}

function receive(next: PanelState): void {
  set(state, next)
  if (next.asked && next.asked.at > read(asked)) {
    set(asked, next.asked.at)
    if (next.asked.started) set(draft, emptyStart)
    show(next.asked.view === 'work' ? { name: 'work', id: next.asked.id } : { name: next.asked.view })
  }
}

function show(next: View): void {
  const before = read(view)
  if (next.name === 'work' && before.name === 'project') set(cameFrom, before.id)
  else if (next.name !== 'work') set(cameFrom, '')
  set(view, next)
  set(preview, null)
  set(notice, null)
  set(texts, {})
  set(chosenOption, ownWords)
  set(openAction, null)
  void load(next)
}

async function load(next: View): Promise<void> {
  if (next.name === 'work') {
    if (read(work)?.id !== next.id) set(work, null)
    await fetchWork(next.id)
  }
  if (next.name === 'start') await fetchForm()
  if (next.name === 'project') {
    if (read(project)?.id !== next.id) set(project, null)
    await fetchProject(next.id)
  }
}

async function fetchWork(id: string): Promise<void> {
  try {
    const answer = await plugin.request('work', { id })
    const current = read(view)
    if (current.name === 'work' && current.id === id) set(work, answer)
  } catch (error) { set(notice, { tone: 'danger', text: messageOf(error) }) }
}

const showsProject = (id: string): boolean => { const current = read(view); return current.name === 'project' && current.id === id }

function receiveProject(next: ProjectView): void { if (showsProject(next.id)) set(project, next) }

async function fetchProject(id: string): Promise<void> {
  try { receiveProject(await plugin.request('project', { id })) } catch (error) { if (showsProject(id)) set(notice, { tone: 'danger', text: messageOf(error) }) }
}

function receiveSteps({ id, steps }: { id: string; steps: WorkStep[] }): void { update(work, item => item?.id === id ? { ...item, steps } : item) }

async function fetchForm(): Promise<void> {
  try {
    const answer = await plugin.request('start-form')
    set(form, answer)
    update(draft, kept => ({ ...kept, project: kept.project || answer.suggested.project, repository: kept.repository || answer.suggested.repository }))
  } catch (error) { set(notice, { tone: 'danger', text: messageOf(error) }) }
}

function changed(next: PanelState): void {
  const before = read(state)?.connection.phase
  receive(next)
  const current = read(view)
  if (next.connection.phase !== 'ready' || read(preview) || read(busy)) return
  if (current.name === 'work' || current.name === 'project' || before !== 'ready') void load(current)
}

/** Runs once before the first render: the panel hears every change and starts from what the worker knows. */
export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('state', changed), plugin.on('project', receiveProject), plugin.on('steps', receiveSteps))
  void plugin.request('state').then(answer => { receive(answer); if (answer.connection.phase === 'ready') void load(read(view)) }, error => set(notice, { tone: 'danger', text: messageOf(error) }))
}

const typedAddress = (): string => read(address) ?? (read(state)?.connection.server || read(state)?.suggestedServer || '')
const connect = () => during('Connecting', async () => receive(await plugin.request('connect', { server: typedAddress() }, { timeoutMs: 60_000 })))
const withPassword = () => during('Signing in', async () => { receive(await plugin.request('password', takeCredentials(read(state)?.connection.server ?? ''), { timeoutMs: 60_000 })) })
const cancelSignIn = () => during('Cancelling', async () => { takeCredentials(read(state)?.connection.server ?? ''); receive(await plugin.request('cancel-sign-in')) })
const signOut = () => during('Signing out', async () => { receive(await plugin.request('sign-out')); set(view, { name: 'board' }) })
const refresh = () => during('Refreshing', async () => { receive(await plugin.request('refresh', undefined, { timeoutMs: 60_000 })); await load(read(view)) })

const answerText = (question: WorkQuestion): string => {
  const option = question.options[Number(read(chosenOption))]
  const added = read(texts).answer?.trim() ?? ''
  return option ? [option.answer, option.consequence, added].filter(Boolean).join('\n\n') : added
}

const ask = (item: WorkView, action: WorkAction) => during('Reading the change', async () => {
  const text = action.kind === 'answer' && item.question ? answerText(item.question) : read(texts)[action.kind] ?? ''
  set(preview, await plugin.request('preview', { id: item.id, kind: action.kind, text, questionId: item.question?.id ?? '' }, { timeoutMs: 60_000 }))
})

const startsMine = (offered: StartForm | null, now: StartInput): boolean => Boolean(offered?.own && (now.mine || offered.problem))
const chosenTarget = (offered: StartForm | null, now: StartInput): string => {
  const own = offered?.own
  if (!own) return ''
  const here = own.targets.find(target => target.repository === (now.repository || offered.suggested.repository))
  return own.targets.find(target => target.key === now.target)?.key ?? here?.key ?? own.target
}

const chosenTeam = (offered: StartForm | null, now: StartInput) => {
  const project = offered?.projects.find(entry => entry.id === now.project)
  return offered?.teams.find(entry => entry.id === (now.team || project?.team || (offered.teams.length === 1 ? offered.teams[0]?.id : '')))
}
const runsHere = (offered: StartForm | null, now: StartInput): boolean => now.here && Boolean(chosenTeam(offered, now)?.computer.includes(now.agent))

const askStart = () => during('Reading the start', async () => set(preview, await plugin.request('start-preview', { ...read(draft), here: runsHere(read(form), read(draft)), mine: startsMine(read(form), read(draft)), target: chosenTarget(read(form), read(draft)) }, { timeoutMs: 60_000 })))

const confirm = (agreed: Preview) => during(agreed.confirm, async () => {
  const { said, id } = await plugin.request('confirm', { token: agreed.token }, { timeoutMs: 120_000 })
  const current = read(view)
  if (current.name === 'start') set(draft, emptyStart)
  if (id && current.name === 'start') show({ name: 'work', id })
  else { set(preview, null); set(openAction, null); set(texts, {}); await load(current) }
  set(notice, { tone: 'success', text: said })
})

const askAgent = (id: string) => during('Reading the work', async () => set(preview, await plugin.request('agent-preview', { id }, { timeoutMs: 60_000 })))

const openWorkspace = (id: string) => during('Opening the branch', async () => {
  const { said } = await plugin.request('open-workspace', { id }, { timeoutMs: 120_000 })
  await fetchWork(id)
  set(notice, { tone: 'success', text: said })
})

const say = (id: string) => during('Sending', async () => {
  const text = (read(messages)[id] ?? '').trim()
  if (!text) return
  receiveProject(await plugin.request('project-say', { id, text }, { timeoutMs: 60_000 }))
  update(messages, now => ({ ...now, [id]: '' }))
})

const stopAnswer = (id: string) => during('Stopping', async () => receiveProject(await plugin.request('project-stop', { id })))

const agreedText = ({ title, brief, facts, text }: ProjectOffer): string => [title, brief, facts, text].filter(Boolean).join('\n\n')

const decide = (id: string, offers: ProjectOffer[], yes: boolean) => during(yes ? 'Starting' : 'Putting it away', async () => {
  for (const offer of offers) receiveProject(await plugin.request('project-decide', { id, offer: offer.id, yes, agreed: agreedText(offer) }, { timeoutMs: 120_000 }))
})

function NoticeLine() {
  const shown = read(notice)
  return shown ? <Callout tone={shown.tone} icon={shown.tone === 'success' ? 'check' : 'warning'} title={shown.tone === 'success' ? 'Done' : 'That did not work'}>{shown.text}</Callout> : null
}

function Busy() {
  const what = read(busy)
  return what ? <Spinner label={what} /> : null
}

function AddressForm({ connection }: { connection: Extract<ConnectionView, { phase: 'signed-out' }> }) {
  const typed = typedAddress()
  return (
    <Stack gap="md">
      <Heading>Connect to Unfold</Heading>
      <Text muted>See what waits for you, start work and open an agent's branch, without leaving this app.</Text>
      {connection.error ? <Callout tone="danger" icon="warning" title="Not signed in">{connection.error}</Callout> : null}
      <Input label="Unfold address" value={typed} placeholder="https://unfold.example.com" onChange={value => set(address, value)} onSubmit={connect} />
      <Button variant="solid" tone="accent" onPress={connect} disabled={Boolean(read(busy)) || !typed.trim()}>Connect</Button>
      {connection.server.startsWith('https://') && typed.trim().replace(/^https:\/\//, '').replace(/\/$/, '') === connection.server.slice(8) ? <GatewayForm server={connection.server} /> : null}
      <Busy />
    </Stack>
  )
}

function ApprovalStep({ connection, cancel = cancelSignIn }: { cancel?: () => void; connection: Extract<ConnectionView, { phase: 'approving' }> }) {
  return (
    <Stack gap="md">
      <Heading>Approve this app in Unfold</Heading>
      <Text>Open the page, sign in, and approve it only when it shows this code:</Text>
      <Heading level={2}>{connection.userCode}</Heading>
      <Button variant="solid" tone="accent" icon="open-external" onPress={() => shell.openExternal(connection.url)}>Open the sign-in page</Button>
      <Spinner label="Waiting for your approval" />
      <Button variant="ghost" onPress={cancel}>Cancel</Button>
    </Stack>
  )
}

function PasswordForm({ connection, cancel = cancelSignIn, submit = withPassword }: { cancel?: () => void; submit?: () => Promise<void>; connection: Extract<ConnectionView, { phase: 'password' }> }) {
  const typed = credentialsFor(connection.server)
  return (
    <Stack gap="md">
      <Heading>Sign in to {connection.server.replace(/^https?:\/\//, '')}</Heading>
      {connection.error ? <Callout tone="danger" icon="warning" title="Not signed in">{connection.error}</Callout> : null}
      <Input label="Name" value={typed.name} onChange={name => update(signIn, now => ({ ...now, [connection.server]: { ...typed, name } }))} />
      <Input label="Password" type="password" value={typed.password} onChange={password => update(signIn, now => ({ ...now, [connection.server]: { ...typed, password } }))} onSubmit={submit} />
      <Row gap="sm">
        <Button variant="solid" tone="accent" onPress={submit} disabled={Boolean(read(busy)) || !typed.name || !typed.password}>Sign in</Button>
        <Button variant="ghost" onPress={cancel}>Cancel</Button>
      </Row>
      <Busy />
    </Stack>
  )
}

function BoardLine({ row, current }: { row: BoardRow; current?: boolean }) {
  return (
    <ListItem title={row.title} current={current} onPress={() => show({ name: 'work', id: row.id })}>
      <Row gap="xs" wrap>
        {row.chip ? <Badge tone={row.tone}>{row.chip}</Badge> : null}
        <Text muted size="xs">{row.where}</Text>
        {row.at ? <Text muted size="xs"><RelativeTime at={row.at} format="short" /></Text> : null}
      </Row>
    </ListItem>
  )
}

function Group({ group }: { group: BoardGroup }) {
  return (
    <Stack gap="xs">
      <Row justify="between">
        <Heading level={3}>{group.title}</Heading>
        <Text muted size="xs">{group.more ? `${group.rows.length}+` : group.rows.length}</Text>
      </Row>
      <List label={group.title}>{group.rows.map(row => <BoardLine key={row.id} row={row} />)}</List>
    </Stack>
  )
}

function ProjectList({ projects }: { projects: PanelState['projects'] }) {
  return projects.length ? <Stack gap="xs"><Heading level={3}>Projects</Heading><List label="Projects">{projects.map(entry => <ListItem key={entry.id} title={entry.name} {...(entry.waiting ? { description: `${entry.waiting} waiting on you` } : {})} icon="folder" onPress={() => show({ name: 'project', id: entry.id })} />)}</List></Stack> : null
}

const gatewayForm = atom<{ server: string; names: string[]; name: string; value: string } | null>(null)

function GatewayForm({ server }: { server: string }) {
  const form = read(gatewayForm)
  const change = (edit: { name?: string; value?: string }) => during('Checking gateway headers', async () => {
    set(gatewayForm, null)
    const names = await plugin.request('space-gateway', { server, ...edit })
    set(gatewayForm, { server, names, name: '', value: '' })
  })
  if (!form || form.server !== server) return <Button variant="ghost" onPress={() => change({})}>Access gateway headers for {server.replace(/^https:\/\//, '')}</Button>
  const save = () => change({ name: form.name.trim(), value: form.value })
  return <Stack gap="xs">
    <Text>These headers go with every request to {server}. Save each header, then reconnect.</Text>
    {form.names.map(name => <Button key={name} variant="ghost" onPress={() => change({ name })}>Remove {name}</Button>)}
    <Input label="Header name" value={form.name} onChange={name => set(gatewayForm, { ...form, name })} />
    <Input label="Header value" type="password" value={form.value} onChange={value => set(gatewayForm, { ...form, value })} onSubmit={save} />
    <Button disabled={!form.name.trim() || !form.value.trim()} onPress={save}>Save header</Button>
    <Button variant="ghost" onPress={() => set(gatewayForm, null)}>Done</Button>
  </Stack>
}

function Servers({ now }: { now: PanelState }) {
  const typed = read(extraAddress)
  const add = (server: string) => during('Connecting', async () => {
    receive(await plugin.request('space-connect', { server }, { timeoutMs: 60_000 }))
    set(extraAddress, null)
  })
  return <Stack gap="md">
    {now.spaces?.map(({ connection, projects, board, problem }) => {
      const server = connection.server
      const remove = () => during('Disconnecting', async () => {
        set(gatewayForm, null)
        takeCredentials(server)
        receive(await plugin.request('space-remove', { server }))
      })
      const submit = () => during('Signing in', async () => {
        const credentials = takeCredentials(server)
        receive(await plugin.request('space-password', { server, ...credentials }, { timeoutMs: 60_000 }))
      })
      return <Stack key={server} gap="sm">
        <Separator />
        <Heading level={2}>{server.replace(/^https?:\/\//, '')}</Heading>
        {server.startsWith('https://') ? <GatewayForm server={server} /> : null}
        {problem ? <Callout tone="warning" title="Not up to date">{problem}</Callout> : null}
        {connection.phase === 'approving' ? <ApprovalStep connection={connection} cancel={remove} /> : null}
        {connection.phase === 'password' ? <PasswordForm connection={connection} cancel={remove} submit={submit} /> : null}
        {connection.phase === 'connecting' ? <Spinner label="Connecting" /> : null}
        {connection.phase === 'signed-out' ? <Stack gap="xs">
          {connection.error ? <Text>{connection.error}</Text> : null}
          <Button onPress={() => add(server)}>Reconnect</Button>
          <Button variant="ghost" onPress={remove}>Remove server</Button>
        </Stack> : null}
        {connection.phase === 'ready' ? <Stack gap="sm">
          <ProjectList projects={projects} />
          {board?.groups.map(group => <Group key={group.key} group={group} />)}
          <Button variant="ghost" onPress={remove}>Disconnect {connection.user}</Button>
        </Stack> : null}
      </Stack>
    })}
    {typed === null ? <Button variant="ghost" icon="add" onPress={() => set(extraAddress, '')}>Add Unfold server</Button> :
      <Stack gap="sm">
        <Input label="Another Unfold address" value={typed} onChange={value => set(extraAddress, value)} onSubmit={() => add(typed)} />
        <Row gap="sm">
          <Button disabled={!typed.trim() || Boolean(read(busy))} onPress={() => add(typed)}>Connect</Button>
          <Button variant="ghost" onPress={() => set(extraAddress, null)}>Cancel</Button>
        </Row>
      </Stack>}
  </Stack>
}

function BoardView({ now }: { now: PanelState }) {
  const { board } = now
  const connection = now.connection.phase === 'ready' ? now.connection : null
  return (
    <Stack gap="md">
      <Row justify="between">
        <Heading>Unfold</Heading>
        <Row gap="xs">
          <Button size="sm" icon="add" onPress={() => show({ name: 'start' })}>Start work</Button>
          <IconButton icon="refresh" label="Refresh" variant="ghost" size="sm" disabled={Boolean(read(busy))} onPress={refresh} />
        </Row>
      </Row>
      <NoticeLine />
      {now.problem ? <Callout tone="warning" icon="warning" title="Not up to date">{now.problem}</Callout> : null}
      {!board && !now.problem ? <Skeleton lines={6} label="Reading Unfold" /> : null}
      {board?.here ? <Stack gap="xs"><Heading level={3}>This workspace</Heading><List label="This workspace"><BoardLine row={board.here} current /></List></Stack> : null}
      {board && !board.groups.length ? <EmptyState icon="check" title="Nothing waits for you" description="Start work, and follow it here." /> : null}
      <ProjectList projects={now.projects} />
      {board?.groups.map(group => <Group key={group.key} group={group} />)}
      <Separator />
      <Row justify="between">
        <Text muted size="xs" truncate>{connection?.demo ? 'Demo' : connection?.user} · {connection?.server.replace(/^https?:\/\//, '')}</Text>
        <Button size="xs" variant="ghost" onPress={signOut}>Sign out</Button>
      </Row>
      {connection?.server.startsWith('https://') ? <GatewayForm server={connection.server} /> : null}
      <Servers now={now} />
    </Stack>
  )
}

function Paragraphs({ text }: { text: string }) {
  return <Stack gap="sm">{text.split(/\n+/).filter(Boolean).map((line, index) => <Text key={index}>{line}</Text>)}</Stack>
}

function ConfirmCard({ agreed }: { agreed: Preview }) {
  return (
    <Card title="Is this what you want?">
      <Stack gap="md">
        <Paragraphs text={agreed.message} />
        <Row gap="sm" wrap>
          <Button variant="solid" tone={agreed.tone === 'danger' ? 'danger' : 'accent'} disabled={Boolean(read(busy))} onPress={() => confirm(agreed)}>{agreed.confirm}</Button>
          <Button variant="ghost" disabled={Boolean(read(busy))} onPress={() => set(preview, null)}>Go back</Button>
        </Row>
        <Busy />
        {agreed.firstMessage ? <Stack gap="sm"><Separator /><Heading level={3}>What your agent is told first</Heading><Paragraphs text={agreed.firstMessage} /></Stack> : null}
      </Stack>
    </Card>
  )
}

function ActionField({ action }: { action: WorkAction }) {
  if (!action.text) return null
  const { label, placeholder, max } = action.text
  return <Textarea label={label} placeholder={placeholder} rows={3} maxLength={max} value={read(texts)[action.kind] ?? ''} onChange={value => update(texts, now => ({ ...now, [action.kind]: value }))} />
}

function QuestionCard({ item, question, action }: { item: WorkView; question: WorkQuestion; action: WorkAction | undefined }) {
  const options = question.options.map((option, index) => ({ value: String(index), label: option.advised ? `${option.answer} (advised)` : option.answer, description: option.consequence }))
  return (
    <Card title="Question for you" description={question.from}>
      <Stack gap="md">
        <Markdown content={question.text} />
        {options.length ? <RadioGroup label="Your choice" value={read(chosenOption)} options={[...options, { value: ownWords, label: 'Something else' }]} onChange={value => set(chosenOption, value)} /> : null}
        {action ? <ActionField action={action} /> : null}
        {action ? <Button variant="solid" tone="accent" disabled={Boolean(read(busy)) || !answerText(question)} onPress={() => ask(item, action)}>{action.label}</Button> : null}
        {item.moreQuestions ? <Text muted size="xs">{item.moreQuestions} more after this one.</Text> : null}
      </Stack>
    </Card>
  )
}

function ActionButton({ item, action }: { item: WorkView; action: WorkAction }) {
  const open = read(openAction) === action.kind
  const text = read(texts)[action.kind]?.trim()
  const press = () => action.text && !open ? set(openAction, action.kind) : ask(item, action)
  return (
    <Stack gap="xs">
      {open ? <ActionField action={action} /> : null}
      <Row gap="xs">
        <Button variant={action.primary || open ? 'solid' : action.tone === 'danger' ? 'ghost' : 'outline'} tone={action.primary || (open && action.tone === 'neutral') ? 'accent' : action.tone} size="sm" disabled={Boolean(read(busy) || action.why) || (open && action.text?.required && !text)} onPress={press}>{action.label}</Button>
        {open ? <Button variant="ghost" size="sm" onPress={() => set(openAction, null)}>Cancel</Button> : null}
      </Row>
      {action.why ? <Text muted size="xs">{action.why}</Text> : null}
    </Stack>
  )
}

function PullRequestCard({ item, pullRequest }: { item: WorkView; pullRequest: NonNullable<WorkView['pullRequest']> }) {
  return (
    <Card title={pullRequest.label}>
      <Stack gap="sm">
        {item.checks ? <Text size="sm" tone={item.checks.tone}>{item.checks.label}</Text> : null}
        <Row><Button size="sm" variant={item.reviewable ? 'solid' : 'outline'} tone={item.reviewable ? 'accent' : 'neutral'} icon="open-external" onPress={() => shell.openExternal(pullRequest.url)}>{item.reviewable ? 'Review it' : 'Open it'}</Button></Row>
      </Stack>
    </Card>
  )
}

function BranchCard({ item }: { item: WorkView }) {
  const { state: standing, note } = item.workspace
  if (standing === 'no-branch') return null
  const reachable = standing === 'open' || standing === 'can-open'
  return (
    <Card title={item.ownWork?.mine ? 'Your branch' : 'The branch'}>
      <Stack gap="sm">
        {reachable ? (
          <Row gap="sm" wrap>
            <Button size="sm" icon="branch" disabled={Boolean(read(busy))} onPress={() => openWorkspace(item.id)}>{standing === 'open' ? 'Show workspace' : 'Open as workspace'}</Button>
            <Button size="sm" variant="outline" icon="agent" disabled={Boolean(read(busy))} onPress={() => askAgent(item.id)}>Open with my agent</Button>
          </Row>
        ) : null}
        <Text muted size="xs">{note}</Text>
      </Stack>
    </Card>
  )
}

function OwnStepNote({ step }: { step: OwnStep }) {
  if (step.state === 'starting') return <Spinner label={step.progress} />
  return step.state === 'waiting' && step.problem ? <Callout tone="warning" icon="warning" title="It did not start here">{step.problem}</Callout> : null
}

function StepsCard({ steps }: { steps: WorkStep[] }) {
  return (
    <Card title="What the agent does now">
      <Stack gap="xs">
        {steps.map(step => <Row key={step.id} gap="xs"><Text muted size="xs">{step.at ? <RelativeTime at={step.at} format="short" /> : null}</Text><Text size="sm" {...(step.tone === 'neutral' ? {} : { tone: step.tone })}>{step.text}</Text></Row>)}
      </Stack>
    </Card>
  )
}

function RunLine({ run }: { run: WorkRun }) {
  return (
    <Stack gap="xs">
      <Row gap="xs" wrap>
        <Text weight="medium">{run.title}</Text>
        <Badge tone={run.tone}>{run.chip}</Badge>
        {run.at ? <Text muted size="xs"><RelativeTime at={run.at} format="short" /></Text> : null}
      </Row>
      {run.summary ? <Text size="sm">{run.summary}</Text> : null}
    </Stack>
  )
}

function Facts({ item }: { item: WorkView }) {
  return (
    <Stack gap="xs">
      <Text muted size="xs">{[item.repository, `Team ${item.team}`, item.spent].filter(Boolean).join(' · ')}</Text>
      <Row><Link href={item.page}>Open in Unfold</Link></Row>
    </Stack>
  )
}

function WorkBody({ item }: { item: WorkView }) {
  const agreed = read(preview)
  const answer = item.actions.find(action => action.kind === 'answer')
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Heading level={2}>{item.title}</Heading>
        <Row gap="xs"><Badge tone={item.tone}>{item.state}</Badge><Text muted size="xs">Work Item {item.id.split('/').pop()}</Text></Row>
        {item.sentence ? <Text>{item.sentence}</Text> : null}
        {item.next ? <Text muted>{item.next}</Text> : null}
      </Stack>
      <NoticeLine />
      {agreed ? <ConfirmCard agreed={agreed} /> : (
        <Stack gap="md">
          {item.question ? <QuestionCard item={item} question={item.question} action={answer} /> : null}
          {item.change ? <Card title="What changed"><Stack gap="sm"><Markdown content={item.change} />{item.notDone ? <Text muted>Not done: {item.notDone}</Text> : null}</Stack></Card> : null}
          {item.pullRequest ? <PullRequestCard item={item} pullRequest={item.pullRequest} /> : null}
          {item.ownStep ? <OwnStepNote step={item.ownStep} /> : null}
          {item.steps.length ? <StepsCard steps={item.steps} /> : null}
          <BranchCard item={item} />
          {item.actions.filter(action => action !== answer).map(action => <ActionButton key={action.kind} item={item} action={action} />)}
          <Busy />
        </Stack>
      )}
      <Facts item={item} />
      {item.runs.length ? <Collapsible title={`What the agents did (${item.runs.length})`}><Stack gap="md">{item.runs.map(run => <RunLine key={run.id} run={run} />)}</Stack></Collapsible> : null}
      {item.task ? <Collapsible title="The task"><Markdown content={item.task} /></Collapsible> : null}
    </Stack>
  )
}

function Brief({ text }: { text: string }) {
  return text.length > briefInFull ? <Collapsible title="What the agents read"><Markdown content={text} /></Collapsible> : <Markdown content={text} />
}

function OfferCard({ id, offer, asked: words }: { id: string; offer: ProjectOffer; asked: string }) {
  const { title, brief, facts, text, state: standing, said, workItemId } = offer
  const closed = standing === 'left' || (standing === 'done' && Boolean(title))
  return (
    <Card {...(title ? { title } : {})}>
      <Stack gap="sm">
        {!closed && title && brief && ![title, words].includes(brief) ? <Brief text={brief} /> : null}
        {!closed && title && facts ? <Text muted size="xs">{facts}</Text> : null}
        {!closed && title && standing === 'open' ? <Collapsible title="Exactly what happens"><Text size="sm">{text}</Text></Collapsible> : null}
        {title ? null : <Text>{text}</Text>}
        {standing === 'open' && said ? <Text muted>{said}</Text> : null}
        {standing === 'open' ? (
          <Row gap="sm" wrap>
            <Button size="sm" variant="solid" tone="accent" disabled={Boolean(read(busy))} onPress={() => decide(id, [offer], true)}>{offer.label}</Button>
            <Button size="sm" variant="ghost" disabled={Boolean(read(busy))} onPress={() => decide(id, [offer], false)}>No</Button>
          </Row>
        ) : null}
        {standing === 'doing' ? <Spinner label={offer.label} /> : null}
        {standing === 'done' ? <Text size="sm" tone="success">{said}</Text> : null}
        {standing === 'done' && workItemId ? <Row><Button size="xs" variant="outline" onPress={() => show({ name: 'work', id: workItemId })}>Open it</Button></Row> : null}
        {standing === 'left' ? <Text muted size="sm">{said || 'You said no.'}</Text> : null}
        {standing === 'failed' ? <Text size="sm" tone="danger">{said || 'This did not happen.'}</Text> : null}
      </Stack>
    </Card>
  )
}

function Part({ id, part, asked: words }: { id: string; part: ProjectPart; asked: string }) {
  if (part.kind === 'said') return <Markdown content={part.text} />
  if (part.kind === 'problem') return <Callout tone="warning" icon="warning">{part.text}</Callout>
  if (part.kind === 'offer') return <OfferCard id={id} offer={part} asked={words} />
  return (
    <List label={part.chip}>
      <ListItem title={part.title} {...(part.waitsFor ? { description: part.waitsFor } : {})} onPress={() => show({ name: 'work', id: part.id })}><Badge tone={part.tone}>{part.chip}</Badge></ListItem>
    </List>
  )
}

const startable = (turn: ProjectTurn): ProjectOffer[] => turn.parts.filter((part): part is ProjectOffer => part.kind === 'offer' && part.state === 'open' && Boolean(part.title))

function Turn({ id, turn }: { id: string; turn: ProjectTurn }) {
  const open = startable(turn)
  return (
    <Stack gap="sm">
      {turn.text ? <Callout title="You"><Paragraphs text={turn.text} /></Callout> : null}
      {turn.parts.map((part, index) => <Part key={part.kind === 'offer' ? part.id : index} id={id} part={part} asked={turn.text} />)}
      {open.length > 1 ? <Row><Button size="sm" disabled={Boolean(read(busy))} onPress={() => decide(id, open, true)}>{`Start all ${open.length}`}</Button></Row> : null}
      {turn.doing ? <Spinner label={turn.doing} /> : null}
      {turn.stopped ? <Text muted size="xs">You stopped this answer.</Text> : null}
    </Stack>
  )
}

function Talk({ item }: { item: ProjectView }) {
  const typed = read(messages)[item.id] ?? ''
  const nothing = !item.turns.length
  const earlier = read(wholeTalk) === item.id ? 0 : Math.max(0, item.turns.length - recentTurns)
  return (
    <Stack gap="md">
      {nothing ? <EmptyState title="What should change?" description={item.mayTalk ? 'Say it in your own words. Unfold turns it into pieces of work, and each one becomes a pull request.' : 'Operators start work here. You see how it stands under Work.'} /> : null}
      {item.older && !earlier ? <Text muted size="xs">Older messages are left out.</Text> : null}
      {earlier ? <Row justify="center"><Button size="xs" variant="ghost" onPress={() => set(wholeTalk, item.id)}>{`Show ${earlier} earlier`}</Button></Row> : null}
      {item.turns.slice(earlier).map(turn => <Turn key={turn.id} id={item.id} turn={turn} />)}
      {item.mayTalk ? (
        <Stack gap="xs">
          <Textarea label="Your message" labelHidden placeholder="What should change, or what do you want to know?" rows={3} maxLength={longestMessage} value={typed} onChange={text => update(messages, now => ({ ...now, [item.id]: text }))} onSubmit={() => say(item.id)} />
          <Row justify="end" gap="sm">
            <Busy />
            {item.answering ? <Button size="sm" icon="stop" onPress={() => stopAnswer(item.id)}>Stop</Button> : <Button size="sm" variant="solid" tone="accent" disabled={Boolean(read(busy)) || !typed.trim()} onPress={() => say(item.id)}>Send</Button>}
          </Row>
        </Stack>
      ) : null}
    </Stack>
  )
}

function ProjectGroup({ group }: { group: ProjectWorkGroup }) {
  return (
    <Stack gap="xs">
      <Row justify="between"><Heading level={3}>{group.title}</Heading><Text muted size="xs">{group.rows.length}</Text></Row>
      <List label={group.title}>
        {group.rows.map(row => (
          <ListItem key={row.id} title={row.title} onPress={() => show({ name: 'work', id: row.id })}>
            <Stack gap="xs">
              {row.waitsFor ? <Text size="sm">{row.waitsFor}</Text> : null}
              <Row gap="xs" wrap><Text muted size="xs">{row.where}</Text>{row.at ? <Text muted size="xs"><RelativeTime at={row.at} format="short" /></Text> : null}</Row>
            </Stack>
          </ListItem>
        ))}
      </List>
    </Stack>
  )
}

function ProjectSide({ item }: { item: ProjectView }) {
  return (
    <Stack gap="md">
      {item.problem ? <Callout tone="warning" icon="warning">{item.problem}</Callout> : null}
      {item.groups.length ? item.groups.map(group => <ProjectGroup key={group.key} group={group} />) : <Text muted>Nothing yet.</Text>}
      {item.goal || item.notes.length ? <Stack gap="xs"><Heading level={3}>What every agent knows</Heading>{item.goal ? <Text>{item.goal}</Text> : null}{item.notes.map((note, index) => <Text key={index} size="sm">{note}</Text>)}</Stack> : null}
    </Stack>
  )
}

const waitingIn = (item: ProjectView): number => item.groups.filter(group => group.key === 'waiting' || group.key === 'review').reduce((count, group) => count + group.rows.length, 0)

function ProjectPage() {
  const item = read(project)
  if (!item) return <Page>{read(notice) ? <NoticeLine /> : <Skeleton lines={8} label="Reading the project" />}</Page>
  const waiting = waitingIn(item)
  return (
    <Page>
      <Row justify="between"><Heading>{item.name}</Heading><Link href={item.page}>Open in Unfold</Link></Row>
      <NoticeLine />
      <Tabs label="Show" value={read(projectTab)} onChange={value => set(projectTab, value)}>
        <Tab value="talk" label="Conversation"><Talk item={item} /></Tab>
        <Tab value="work" label={waiting ? `Work (${waiting})` : 'Work'}><ProjectSide item={item} /></Tab>
      </Tabs>
    </Page>
  )
}

function Page({ children }: { children?: OrcaNode }) {
  const from = read(cameFrom)
  return (
    <Stack gap="md">
      <Row><Button size="sm" variant="ghost" onPress={() => show(from ? { name: 'project', id: from } : { name: 'board' })}>{from ? 'Back to the project' : 'Back to all work'}</Button></Row>
      {children}
    </Stack>
  )
}

function WorkPage() {
  const item = read(work)
  return <Page>{item ? <WorkBody item={item} /> : read(notice) ? <NoticeLine /> : <Skeleton lines={8} label="Reading the Work Item" />}</Page>
}

function choose(change: Partial<StartInput>): void { update(draft, now => ({ ...now, ...change })) }

function OwnWorkFields({ offered, own }: { offered: StartForm; own: NonNullable<StartForm['own']> }) {
  const now = read(draft)
  const target = chosenTarget(offered, now)
  return (
    <Stack gap="md">
      {own.targets.length > 1 ? <Select label="Repository" value={target} placeholder="Choose a repository" options={own.targets.map(entry => ({ value: entry.key, label: entry.label }))} onChange={value => choose({ target: value })} /> : <Text muted size="xs">In {own.targets[0]?.label}.</Text>}
      {own.teams.length > 1 ? <Select label="Team" value={own.teams.includes(now.team) ? now.team : own.team} options={own.teams.map(name => ({ value: name, label: name }))} onChange={team => choose({ team })} /> : null}
      <Checkbox label="Have an agent read my pull request when I open it" description="You get its findings as a comment. That uses the Team's budget, and you can also ask for it later." checked={now.read} onChange={checked => choose({ read: checked })} />
      <Button variant="solid" tone="accent" disabled={Boolean(read(busy)) || !now.title.trim() || !target} onPress={askStart}>Review and take it on</Button>
      <Busy />
    </Stack>
  )
}

function StartFields({ offered }: { offered: StartForm }) {
  const now = read(draft)
  const mine = startsMine(offered, now)
  return (
    <Stack gap="md">
      <Input label="What must be done" placeholder="Show VAT per line on the order confirmation" maxLength={200} value={now.title} onChange={title => choose({ title })} />
      <Textarea label={mine ? 'Brief (optional)' : 'Brief'} placeholder="What must change, where, and how you will know it works" rows={8} value={now.brief} onChange={brief => choose({ brief })} />
      {offered.own && !offered.problem ? <RadioGroup label="Who does it" value={mine ? myself : agents} options={[{ value: agents, label: 'Agents', description: 'They build it, test it and open the pull request.' }, { value: myself, label: 'I do', description: 'No agent starts and nothing is spent. You get a branch here, and Unfold follows your pull request.' }]} onChange={value => choose({ mine: value === myself })} /> : null}
      {offered.own && offered.problem ? <Callout tone="neutral" title="Only work you do yourself">{offered.problem}</Callout> : null}
      {offered.own && mine ? <OwnWorkFields offered={offered} own={offered.own} /> : <AgentFields offered={offered} />}
    </Stack>
  )
}

function AgentFields({ offered }: { offered: StartForm }) {
  const now = read(draft)
  const project = offered.projects.find(entry => entry.id === now.project)
  const repositories = project ? project.repositories : offered.repositories
  const team = chosenTeam(offered, now)
  const complete = Boolean(now.title.trim() && now.brief.trim() && (now.repository || repositories.length === 1) && team)
  const options = (names: string[]) => names.map(name => ({ value: name, label: name }))
  return (
    <Stack gap="md">
      {offered.projects.length ? <Select label="Project" value={now.project || noProject} options={[{ value: noProject, label: 'No project' }, ...offered.projects.map(entry => ({ value: entry.id, label: entry.name }))]} onChange={value => choose({ project: value === noProject ? '' : value, repository: '', team: '', agent: '' })} /> : null}
      {repositories.length > 1 ? <Select label="Repository" value={now.repository} placeholder="Choose a repository" options={options(repositories)} onChange={repository => choose({ repository })} /> : null}
      {offered.teams.length > 1 && !project?.team ? <Select label="Team" value={now.team} placeholder="Choose a Team" options={options(offered.teams.map(entry => entry.id))} onChange={value => choose({ team: value, agent: '' })} /> : null}
      {team?.agents.length ? <Select label="Agent" value={now.agent || teamsChoice} options={[{ value: teamsChoice, label: project ? "The project's choice" : "The Team's choice" }, ...team.agents.map(agent => ({ value: agent.name, label: agent.label }))]} onChange={value => choose({ agent: value === teamsChoice ? '' : value })} /> : null}
      {team?.computer.includes(now.agent) ? <Checkbox label="Run the building step on this computer" description="The cluster's own agent does it here, in closed containers in Docker. It cannot reach your files, your sign-ins or the internet." checked={now.here} onChange={checked => choose({ here: checked })} /> : null}
      {repositories.length === 1 ? <Text muted size="xs">In {repositories[0]}{team ? ` with Team ${team.id}` : ''}.</Text> : null}
      <Button variant="solid" tone="accent" disabled={Boolean(read(busy)) || !complete} onPress={askStart}>Review and start</Button>
      <Busy />
    </Stack>
  )
}

function StartPage() {
  const offered = read(form)
  const agreed = read(preview)
  return (
    <Page>
      <Heading>Start work</Heading>
      <NoticeLine />
      {agreed ? <ConfirmCard agreed={agreed} /> : !offered ? <Skeleton lines={6} label="Reading what you can start" /> : offered.problem && !offered.own ? <Callout tone="warning" icon="warning" title="You cannot start work yet">{offered.problem}</Callout> : <StartFields offered={offered} />}
    </Page>
  )
}

function SignInPage({ connection }: { connection: ConnectionView }) {
  if (connection.phase === 'approving') return <ApprovalStep connection={connection} />
  if (connection.phase === 'password') return <PasswordForm connection={connection} />
  if (connection.phase === 'connecting') return <Spinner label={`Connecting to ${connection.server}`} />
  return connection.phase === 'signed-out' ? <AddressForm connection={connection} /> : null
}

export default function Panel() {
  const now = read(state)
  if (!now) return read(notice) ? <NoticeLine /> : <Skeleton lines={6} label="Starting Unfold" />
  if (now.connection.phase !== 'ready' && (!now.spaces?.length || read(view).name === 'board')) return <Stack gap="md"><SignInPage connection={now.connection} />{now.spaces?.length ? <Servers now={now} /> : null}</Stack>
  const current = read(view)
  if (current.name === 'work') return <WorkPage />
  if (current.name === 'project') return <ProjectPage />
  return current.name === 'start' ? <StartPage /> : <BoardView now={now} />
}
