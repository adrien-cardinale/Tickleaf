import { expect } from "bun:test"
import type { Space } from "@tickleaf/core"
import { type Db, tasks } from "@tickleaf/db"
import { isNull } from "@tickleaf/db/orm"
import type { StoreOptions } from "../../../../server/src/store"
import { toBase64 } from "../crypto/envelope"
import { createProject, listProjects } from "../services/projects"
import { createTask, listAllTasks } from "../services/tasks"
import {
  acceptInvite,
  createInvite,
  createSpace,
  listMembers,
  listSpaces,
  removeMember,
  shareProject,
  spaceVault,
} from "../sharing"
import { memberKeysFor } from "../sharing/member-keys"
import { openRemoteLog } from "../sharing/remote-log"
import { planRotation } from "../sharing/rotation"
import { type Device, openDevice, SERVER_URL, syncDevice } from "./space-devices"
import { openTestRelay, type TestRelay } from "./sync-relay"

/** The relay everybody uses. A test may replace its `fetch`. */
export let relay: TestRelay
const opened: TestRelay[] = []

export function openRelay(options: StoreOptions = {}): void {
  relay = openTestRelay(options)
  opened.push(relay)
}

export function closeRelays(): void {
  for (const { store } of opened.splice(0)) store.close()
}

export type Person = Device & { name: string }

export async function person(
  name: string,
  options: { masterKey?: Uint8Array; hasRelay?: boolean } = {},
): Promise<Person> {
  const device = await openDevice((url, init) => relay.fetch(url, init), options.masterKey, options.hasRelay ?? true)
  return Object.assign(device, { name })
}

export async function newSpace(owner: Person, name = "Famille"): Promise<Space> {
  const { db, masterKey } = owner
  const space = await createSpace(db, { name, memberName: owner.name, serverUrl: SERVER_URL, masterKey })
  await syncDevice(owner)
  return space
}

export async function onlySpace(device: Device): Promise<Space> {
  const [space, ...others] = await listSpaces(device.db)
  expect(others).toEqual([])
  if (!space) throw new Error("missing space")
  return space
}

export async function invite(owner: Person, options = {}) {
  return createInvite(owner.remote, await onlySpace(owner), { inviterName: owner.name, ...options })
}

export async function join(guest: Person, link: string): Promise<Space> {
  const space = await acceptInvite(guest.access, guest.remote, link, guest.name)
  await syncDevice(guest)
  return space
}

export async function sharedList(owner: Person, spaceId: string, titles: readonly string[] = ["Pain", "Lait"]) {
  const project = await createProject(owner.db, "Courses")
  for (const title of titles) await createTask(owner.db, { title, due: null, projectId: project.id })
  const shared = await shareProject(owner.db, project.id, spaceId)
  await syncDevice(owner)
  return shared
}

/** Ana owns a list, Bo and Mallory joined it, and everyone is up to date. */
export async function family() {
  const [ana, bo, mallory] = [await person("Ana"), await person("Bo"), await person("Mallory")]
  const space = await newSpace(ana)
  const list = await sharedList(ana, space.id)
  const { link } = await invite(ana)
  await join(bo, link)
  await join(mallory, link)
  await syncAll(ana, bo, mallory)
  return { ana, bo, mallory, space, list }
}

export async function syncAll(...devices: Device[]): Promise<void> {
  for (let round = 0; round < 3; round += 1) for (const device of devices) await syncDevice(device)
}

export async function titlesOf({ db }: Device): Promise<string[]> {
  return (await listAllTasks(db)).map((task) => task.title).sort()
}

export async function namesIn(device: Device): Promise<string[]> {
  return (await listMembers(device.db, (await onlySpace(device)).id)).map((member) => member.name).sort()
}

export async function memberNamed(device: Device, name: string): Promise<string> {
  const member = (await listMembers(device.db, (await onlySpace(device)).id)).find((row) => row.name === name)
  if (!member) throw new Error(`missing member ${name}`)
  return member.id
}

export async function taskNamed(device: Device, title: string) {
  const task = (await listAllTasks(device.db)).find((row) => row.title === title)
  if (!task) throw new Error(`missing task ${title}`)
  return task
}

export async function addTask(device: Device, title: string) {
  const [project] = (await listProjects(device.db)).filter((candidate) => candidate.spaceId !== null)
  return createTask(device.db, { title, due: null, projectId: project?.id ?? null })
}

export async function remove(by: Person, name: string) {
  return removeMember(by.access, by.remote, (await onlySpace(by)).id, await memberNamed(by, name))
}

export function spaceLog(device: Device, space: Space) {
  return spaceVault(space).then((vault) => openRemoteLog(device.remote, space.serverUrl, vault))
}

/** A change of key that Mallory prepares for the others, without herself on the list. */
export async function trapFor(mallory: Person, space: Space) {
  const me = await memberKeysFor(mallory.masterKey, space.id)
  const others = (await listMembers(mallory.db, space.id)).filter(({ id }) => id !== me.id)
  const { key, rotation } = await planRotation(space.id, others, me)
  return { rotation, space: { key: toBase64(key), serverUrl: SERVER_URL } }
}

export async function pendingTasks(db: Db): Promise<number> {
  return (await db.select().from(tasks).where(isNull(tasks.syncVersion))).length
}
