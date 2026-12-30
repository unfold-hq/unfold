import { atom, Badge, Button, Callout, Card, Checkbox, Collapsible, EmptyState, Heading, IconButton, Input, Link, List, ListItem, Markdown, plugin, RadioGroup, read, RelativeTime, Row, Select, Separator, set, shell, Skeleton, Spinner, Stack, Text, Textarea, update, type OrcaNode, type PanelContext } from 'orca'
import type { ActionKind, BoardGroup, BoardRow, ConnectionView, OwnStep, PanelState, Preview, StartForm, StartInput, WorkAction, WorkQuestion, WorkRun, WorkView } from './contract.ts'

type View = { name: 'board' } | { name: 'work'; id: string } | { name: 'start' }
type Notice = { tone: 'success' | 'danger'; text: string }

const noProject = 'none'
const ownWords = 'own-words'
const teamsChoice = 'team'
const agents = 'agents'
const myself = 'myself'
const emptyStart: StartInput = { project: '', repository: '', team: '', agent: '', title: '', brief: '', mine: false, target: '', read: false }

const state = atom<PanelState | null>(null)
const view = atom<View>('view', { name: 'board' }, { persist: 'plugin' })
const asked = atom('asked', 0, { persist: 'plugin' })
const work = atom<WorkView | null>(null)
const form = atom<StartForm | null>(null)
const draft = atom<StartInput>('draft', emptyStart, { persist: 'plugin' })
const texts = atom<Partial<Record<ActionKind, string>>>({})
const chosenOption = atom(ownWords)
const openAction = atom<ActionKind | null>(null)
const preview = atom<Preview | null>(null)
const busy = atom('')
const notice = atom<Notice | null>(null)
const address = atom<string | null>(null)
const signIn = atom({ name: '', password: '' })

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
}

async function fetchWork(id: string): Promise<void> {
  try {
    const answer = await plugin.request('work', { id })
    const current = read(view)
    if (current.name === 'work' && current.id === id) set(work, answer)
  } catch (error) { set(notice, { tone: 'danger', text: messageOf(error) }) }
}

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
  if (current.name === 'work' || before !== 'ready') void load(current)
}

/** Runs once before the first render: the panel hears every change and starts from what the worker knows. */
export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('state', changed))
  void plugin.request('state').then(answer => { receive(answer); if (answer.connection.phase === 'ready') void load(read(view)) }, error => set(notice, { tone: 'danger', text: messageOf(error) }))
}

const typedAddress = (): string => read(address) ?? (read(state)?.connection.server || read(state)?.suggestedServer || '')
const connect = () => during('Connecting', async () => receive(await plugin.request('connect', { server: typedAddress() }, { timeoutMs: 60_000 })))
const withPassword = () => during('Signing in', async () => { receive(await plugin.request('password', read(signIn), { timeoutMs: 60_000 })); set(signIn, { name: '', password: '' }) })
const cancelSignIn = () => during('Cancelling', async () => receive(await plugin.request('cancel-sign-in')))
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

const askStart = () => during('Reading the start', async () => set(preview, await plugin.request('start-preview', { ...read(draft), mine: startsMine(read(form), read(draft)), target: chosenTarget(read(form), read(draft)) }, { timeoutMs: 60_000 })))

const confirm = (agreed: Preview) => during(agreed.confirm, async () => {
  const { said, id } = await plugin.request('confirm', { token: agreed.token }, { timeoutMs: 120_000 })
  const current = read(view)
  if (current.name === 'start') set(draft, emptyStart)
  if (id && current.name === 'start') show({ name: 'work', id })
  else { set(preview, null); set(openAction, null); set(texts, {}); await load(current) }
  set(notice, { tone: 'success', text: said })
})

const askAgent = (id: string) => during('Reading the work', async () => set(preview, await plugin.request('agent-preview', { id }, { timeoutMs: 60_000 })))

const take = (id: string) => during('Taking the step', async () => {
  set(preview, await plugin.request('take', { id }, { timeoutMs: 90_000 }))
  await fetchWork(id)
})

const openWorkspace = (id: string) => during('Opening the branch', async () => {
  const { said } = await plugin.request('open-workspace', { id }, { timeoutMs: 120_000 })
  await fetchWork(id)
  set(notice, { tone: 'success', text: said })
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
      <Text muted>See what waits for you, start work and open an agent's branch, without leaving Orca.</Text>
      {connection.error ? <Callout tone="danger" icon="warning" title="Not signed in">{connection.error}</Callout> : null}
      <Input label="Unfold address" value={typed} placeholder="https://unfold.example.com" onChange={value => set(address, value)} onSubmit={connect} />
      <Button variant="solid" tone="accent" onPress={connect} disabled={Boolean(read(busy)) || !typed.trim()}>Connect</Button>
      <Busy />
    </Stack>
  )
}

function ApprovalStep({ connection }: { connection: Extract<ConnectionView, { phase: 'approving' }> }) {
  return (
    <Stack gap="md">
      <Heading>Approve Orca in Unfold</Heading>
      <Text>Open the page, sign in, and approve it only when it shows this code:</Text>
      <Heading level={2}>{connection.userCode}</Heading>
      <Button variant="solid" tone="accent" icon="open-external" onPress={() => shell.openExternal(connection.url)}>Open the sign-in page</Button>
      <Spinner label="Waiting for your approval" />
      <Button variant="ghost" onPress={cancelSignIn}>Cancel</Button>
    </Stack>
  )
}

function PasswordForm({ connection }: { connection: Extract<ConnectionView, { phase: 'password' }> }) {
  const typed = read(signIn)
  return (
    <Stack gap="md">
      <Heading>Sign in to {connection.server.replace(/^https?:\/\//, '')}</Heading>
      {connection.error ? <Callout tone="danger" icon="warning" title="Not signed in">{connection.error}</Callout> : null}
      <Input label="Name" value={typed.name} onChange={name => update(signIn, now => ({ ...now, name }))} />
      <Input label="Password" type="password" value={typed.password} onChange={password => update(signIn, now => ({ ...now, password }))} onSubmit={withPassword} />
      <Row gap="sm">
        <Button variant="solid" tone="accent" onPress={withPassword} disabled={Boolean(read(busy)) || !typed.name || !typed.password}>Sign in</Button>
        <Button variant="ghost" onPress={cancelSignIn}>Cancel</Button>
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
      {board?.groups.map(group => <Group key={group.key} group={group} />)}
      <Separator />
      <Row justify="between">
        <Text muted size="xs" truncate>{connection?.demo ? 'Demo' : connection?.user} · {connection?.server.replace(/^https?:\/\//, '')}</Text>
        <Button size="xs" variant="ghost" onPress={signOut}>Sign out</Button>
      </Row>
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

function OwnStepCard({ item, step }: { item: WorkView; step: OwnStep }) {
  const { state: standing, note } = item.workspace
  const missing = standing === 'no-project'
  const opens = standing === 'open' || (standing === 'can-open' && step.state === 'taken')
  return (
    <Card title="On your own computer">
      <Stack gap="sm">
        <Row gap="sm" wrap>
          {opens ? <Button size="sm" icon="branch" disabled={Boolean(read(busy))} onPress={() => openWorkspace(item.id)}>{standing === 'open' ? 'Show workspace' : 'Open as workspace'}</Button> : null}
          <Button size="sm" variant={step.state === 'waiting' ? 'solid' : 'outline'} tone={step.state === 'waiting' ? 'accent' : 'neutral'} icon="agent" disabled={Boolean(read(busy)) || missing} onPress={() => take(item.id)}>{step.state === 'waiting' ? 'Take it' : 'Start my agent'}</Button>
        </Row>
        <Text muted size="xs">{missing ? note : step.state === 'waiting' ? 'You read the task before your agent starts on it, in a workspace of its own.' : 'Your agent goes on where the branch stands.'}</Text>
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
        <Row gap="xs"><Badge tone={item.tone}>{item.state}</Badge><Text muted size="xs">Work Item {item.id}</Text></Row>
        {item.sentence ? <Text>{item.sentence}</Text> : null}
        {item.next ? <Text muted>{item.next}</Text> : null}
      </Stack>
      <NoticeLine />
      {agreed ? <ConfirmCard agreed={agreed} /> : (
        <Stack gap="md">
          {item.question ? <QuestionCard item={item} question={item.question} action={answer} /> : null}
          {item.change ? <Card title="What changed"><Stack gap="sm"><Markdown content={item.change} />{item.notDone ? <Text muted>Not done: {item.notDone}</Text> : null}</Stack></Card> : null}
          {item.pullRequest ? <PullRequestCard item={item} pullRequest={item.pullRequest} /> : null}
          {item.ownStep?.mine ? <OwnStepCard item={item} step={item.ownStep} /> : <BranchCard item={item} />}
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

function Page({ children }: { children?: OrcaNode }) {
  return (
    <Stack gap="md">
      <Row><Button size="sm" variant="ghost" onPress={() => show({ name: 'board' })}>Back to all work</Button></Row>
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
  const team = offered.teams.find(entry => entry.id === (now.team || project?.team || (offered.teams.length === 1 ? offered.teams[0]?.id : '')))
  const complete = Boolean(now.title.trim() && now.brief.trim() && (now.repository || repositories.length === 1) && team)
  const options = (names: string[]) => names.map(name => ({ value: name, label: name }))
  return (
    <Stack gap="md">
      {offered.projects.length ? <Select label="Project" value={now.project || noProject} options={[{ value: noProject, label: 'No project' }, ...offered.projects.map(entry => ({ value: entry.id, label: entry.name }))]} onChange={value => choose({ project: value === noProject ? '' : value, repository: '', team: '', agent: '' })} /> : null}
      {repositories.length > 1 ? <Select label="Repository" value={now.repository} placeholder="Choose a repository" options={options(repositories)} onChange={repository => choose({ repository })} /> : null}
      {offered.teams.length > 1 && !project?.team ? <Select label="Team" value={now.team} placeholder="Choose a Team" options={options(offered.teams.map(entry => entry.id))} onChange={value => choose({ team: value, agent: '' })} /> : null}
      {team?.agents.length ? <Select label="Agent" value={now.agent || teamsChoice} options={[{ value: teamsChoice, label: project ? "The project's choice" : "The Team's choice" }, ...team.agents.map(agent => ({ value: agent.name, label: agent.label }))]} onChange={value => choose({ agent: value === teamsChoice ? '' : value })} /> : null}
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
  if (now.connection.phase !== 'ready') return <SignInPage connection={now.connection} />
  const current = read(view)
  if (current.name === 'work') return <WorkPage />
  return current.name === 'start' ? <StartPage /> : <BoardView now={now} />
}
