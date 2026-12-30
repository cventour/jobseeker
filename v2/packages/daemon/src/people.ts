import type { JobStore } from "./db/store.js";
import type { ContactRow } from "./db/types.js";

export interface PersonView extends ContactRow {
  lastTouch: string | null;
  nextStep: string | null;
  sources: string[];
  mergeId: string | null;
}

export interface MergeSuggestion {
  leftId: string;
  rightId: string;
  email: string;
  reason: string;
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
    const sources = [...new Set(related.map((conversation) => conversation.channel))];
    return {
      ...contact,
      lastTouch,
      nextStep: next?.detail ?? next?.type ?? null,
      sources: sources.length ? sources : ["recorded"],
      mergeId: null,
    };
  });
}

export function mergeSuggestions(store: JobStore): MergeSuggestion[] {
  const groups = new Map<string, PersonView[]>();
  for (const person of peopleView(store)) {
    const email = person.email?.trim().toLowerCase();
    if (!email) continue;
    const group = groups.get(email) ?? [];
    group.push(person);
    groups.set(email, group);
  }
  const suggestions: MergeSuggestion[] = [];
  for (const [email, group] of groups) {
    if (group.length < 2) continue;
    const [left, ...rest] = group;
    for (const right of rest) {
      suggestions.push({
        leftId: left!.id,
        rightId: right.id,
        email,
        reason: `Both contacts use the same email address, ${email}.`,
      });
    }
  }
  return suggestions;
}

export interface UnmatchedThread {
  id: string;
  channel: string;
  subject: string;
  preview: string;
  lastMessageAt: string | null;
}

export function unmatchedThreads(store: JobStore): UnmatchedThread[] {
  return store
    .listConversations()
    .filter(
      (conversation) =>
        (conversation.channel === "linkedin" || conversation.channel === "whatsapp") &&
        !conversation.contact_id,
    )
    .map((conversation) => ({
      id: conversation.id,
      channel: conversation.channel,
      subject: conversation.subject ?? "Unnamed thread",
      preview: store.listMessages(conversation.id).at(-1)?.body ?? "",
      lastMessageAt: conversation.last_message_at,
    }));
}

export function attachUnmatchedThread(
  store: JobStore,
  conversationId: string,
  contactId: string,
): UnmatchedThread {
  const conversation = store.listConversations().find((row) => row.id === conversationId);
  if (!conversation) throw new Error("Thread not found");
  if (conversation.channel !== "linkedin" && conversation.channel !== "whatsapp") {
    throw new Error("Only unmatched chat threads can be attached here");
  }
  const contact = store.getContact(contactId);
  if (!contact) throw new Error("Contact not found");
  store.upsertConversation({
    id: conversation.id,
    channel: conversation.channel,
    contact_id: contact.id,
  });
  return {
    id: conversation.id,
    channel: conversation.channel,
    subject: conversation.subject ?? "Unnamed thread",
    preview: store.listMessages(conversation.id).at(-1)?.body ?? "",
    lastMessageAt: conversation.last_message_at,
  };
}

export function openMerges(
  store: JobStore,
): Array<{ id: string; keptId: string; absorbedName: string | null }> {
  return store.listOpenMerges().map((merge) => {
    const absorbed = JSON.parse(merge.absorbed_json) as ContactRow;
    return {
      id: merge.id,
      keptId: merge.kept_id,
      absorbedName: absorbed.name ?? absorbed.email,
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
