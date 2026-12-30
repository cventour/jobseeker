const JOB_RE =
  /\b(interview|application|applied|recruiter|recruiting|role|position|offer|availability|resume|cv|hiring|candidate|onsite|screen)\b/i;

export function isJobRelated(text: string): boolean {
  return JOB_RE.test(text);
}

export function parseMailbox(header: string): { email: string | null; name: string | null } {
  const angled = /^(?:"?([^"<]*)"?\s*)?<([^>]+)>$/.exec(header.trim());
  if (angled) {
    const email = angled[2]?.trim() || null;
    const rawName = angled[1]?.trim() || "";
    const name = rawName && email && rawName.toLowerCase() !== email.toLowerCase() ? rawName : null;
    return { email, name };
  }
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(header.trim()) ? header.trim() : null;
  return { email, name: null };
}
