import type { JobStore } from "./db/store.js";
import type { ContactRow } from "./db/types.js";

export interface PersonView extends ContactRow {
  lastTouch: string | null;
  nextStep: string | null;
  mergeId: string | null;
}

export function peopleView(store: JobStore): PersonView[] {
  const conversations = store.listConversations();
  const tasks = store.listTasks().filter((task) => task.status === "open");
  return store.listContacts().map((contact) => {
    const related = conversations.filter((conversation) => conversation.contact_id === contact.id);
    const lastTouch =
      related
        .map((conversation) => conversation.last_message_at)
        .filter((value): value is string => Boolean(value))
        .sort()
        .at(-1) ?? null;
    const next = tasks.find(
      (task) => task.who && contact.name && task.who.toLowerCase() === contact.name.toLowerCase(),
    );
    return {
      ...contact,
      lastTouch,
      nextStep: next?.detail ?? next?.type ?? null,
      mergeId: null,
    };
  });
}

export function mergeContacts(
  store: JobStore,
  leftId: string,
  rightId: string,
): { mergeId: string } {
  const left = store.getContact(leftId);
  const right = store.getContact(rightId);
  if (!left || !right) throw new Error("Contact not found");
  const leftEmail = left.email?.trim().toLowerCase() ?? "";
  const rightEmail = right.email?.trim().toLowerCase() ?? "";
  if (!leftEmail || leftEmail !== rightEmail) {
    throw new Error("Contacts can be merged only when the email address matches exactly");
  }
  const mergeId = store.recordMerge(left.id, right);
  store.deleteContact(right.id);
  return { mergeId };
}

export function undoMerge(store: JobStore, mergeId: string): void {
  const merge = store.getMerge(mergeId);
  if (!merge || merge.undone) throw new Error("Merge not found");
  const absorbed = JSON.parse(merge.absorbed_json) as ContactRow;
  store.upsertContact(absorbed);
  store.markMergeUndone(mergeId);
}
