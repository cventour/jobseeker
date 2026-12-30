const LIMIT_MB = 300;

export function evaluateMemoryGate(samples, limitMb = LIMIT_MB) {
  const at60 = samples.find((sample) => sample.atMs === 60000);
  if (!at60) {
    return { ok: false, reason: "Memory gate needs the 60s sample" };
  }
  const privateValues = samples.map((sample) => sample.totalPrivateMb);
  if (privateValues.some((value) => typeof value !== "number" || Number.isNaN(value))) {
    return { ok: false, reason: "Memory gate needs private bytes for every sample" };
  }
  const peakPrivateMb = Math.max(...privateValues);
  if (peakPrivateMb >= limitMb) {
    return {
      ok: false,
      reason: `Peak private bytes were ${peakPrivateMb} MB; gate is under ${limitMb} MB`,
      peakPrivateMb,
      workingSetAt60Mb: at60.totalMb,
    };
  }
  if (at60.totalMb >= limitMb) {
    return {
      ok: false,
      reason: `Working set at 60s was ${at60.totalMb} MB; gate is under ${limitMb} MB`,
      peakPrivateMb,
      workingSetAt60Mb: at60.totalMb,
    };
  }
  return { ok: true, peakPrivateMb, workingSetAt60Mb: at60.totalMb };
}
