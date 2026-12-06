import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { CLOUD_CHECK_SCAN_RULES, type CloudCheckStopRule } from "../private-agent/cloud-check";
import { writeFileAtomically } from "../private-agent/loop-ledger";
import { CLOUD_CHECK_CAMPAIGN_ID } from "./cloud-check-config";

/**
 * The general tasks' data folder's own record of the cloud check's scan-hit stops (the coordinator's decision of 2026-12-06). The check's
 * ledger sits in the folder its profile names, so a launch without that profile cannot read a stop there. A scan hit on anything but an
 * e-mail address is therefore mirrored here, and every launch with this data folder reads the markers, with or without the profile.
 *
 * A marker holds the campaign's ID, the rules that hit and the time, never the text that hit or anything else from the packet. A marker not
 * yet cleared stops every cloud call, a consultation's included, and so does a file that cannot be read. A launch whose profile names a new
 * campaign, one with no marker here whose ledger shows no stop, notes the clearing in each marker stopped before its ledger first recorded
 * it: the campaign that cleared it, and when. A campaign recorded before a stop is not new to it, so an older profile named again clears
 * nothing it did not precede. A cleared marker no longer blocks, even with the profile unset later. Another data folder's markers clear only
 * when a launch with that folder sees the new campaign.
 */
export const CLOUD_CHECK_STOP_MARKER_FILE = "cloud-check-stop-markers.json";
const STOP_RULES = CLOUD_CHECK_SCAN_RULES.filter((rule): rule is CloudCheckStopRule => rule !== "email");
/** A file larger than this, or holding more markers, is unreadable: each marker is one stopped campaign, so neither is ever near. */
const MAX_FILE_BYTES = 256 * 1024;
const MAX_MARKERS = 1024;

const CampaignIdSchema = z.string().regex(CLOUD_CHECK_CAMPAIGN_ID);
const MarkerSchema = z.object({
  campaignId: CampaignIdSchema,
  // Sorted and each once, as they are written.
  rules: z.array(z.enum(STOP_RULES)).min(1).refine(rules => rules.every((rule, index) => index === 0 || rules[index - 1]! < rule)),
  stoppedAt: z.string().datetime(),
  cleared: z.object({ campaignId: CampaignIdSchema, at: z.string().datetime() }).strict().optional(),
}).strict().refine(marker => marker.cleared?.campaignId !== marker.campaignId);
const MarkersFileSchema = z.object({ version: z.literal(1), markers: z.array(MarkerSchema).max(MAX_MARKERS) }).strict()
  // A campaign has at most one marker not yet cleared; a stop of a campaign whose markers are all cleared adds another.
  .refine(file => { const open = file.markers.filter(marker => marker.cleared === undefined).map(marker => marker.campaignId); return new Set(open).size === open.length; });

export interface CloudCheckStopMarker { campaignId: string; rules: CloudCheckStopRule[]; stoppedAt: string; cleared?: { campaignId: string; at: string } }
export type CloudCheckStopMarkers = { status: "absent" } | { status: "read"; markers: CloudCheckStopMarker[] } | { status: "unreadable" };

/**
 * Reads the markers without following a link. A file that is not a regular file, too large, or not exactly as written is unreadable.
 * O_NONBLOCK keeps a FIFO in the file's place from blocking the open, so a launch reads it as unreadable instead of hanging.
 */
export function readCloudCheckStopMarkers(root: string): CloudCheckStopMarkers {
  let descriptor: number;
  try { descriptor = openSync(join(root, CLOUD_CHECK_STOP_MARKER_FILE), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT" ? { status: "absent" } : { status: "unreadable" }; }
  try {
    const info = fstatSync(descriptor);
    if (!info.isFile() || info.size > MAX_FILE_BYTES) return { status: "unreadable" };
    const parsed = MarkersFileSchema.safeParse(JSON.parse(readFileSync(descriptor, "utf8")));
    return parsed.success ? { status: "read", markers: parsed.data.markers } : { status: "unreadable" };
  } catch { return { status: "unreadable" }; }
  finally { closeSync(descriptor); }
}

/**
 * A clearing: the new campaign, when it is noted, and `since`, when the campaign's ledger first recorded it. Only a stop before `since` is
 * cleared: a campaign the ledger recorded before a stop is not new to it.
 */
export interface CloudCheckStopClearing { campaignId: string; at: string; since: string }
/** Whether a clearing reaches a marker: one not yet cleared, of another campaign, stopped before the clearing campaign was first recorded. */
function clears(marker: CloudCheckStopMarker, clearing: Pick<CloudCheckStopClearing, "campaignId" | "since">): boolean {
  return marker.cleared === undefined && marker.campaignId !== clearing.campaignId && Date.parse(marker.stoppedAt) < Date.parse(clearing.since);
}
/** The markers after a clearing: each one it reaches notes the campaign that cleared it and when. */
export function clearedCloudCheckStopMarkers(markers: readonly CloudCheckStopMarker[], clearing: CloudCheckStopClearing): CloudCheckStopMarker[] {
  return markers.map(marker => clears(marker, clearing) ? { ...marker, cleared: { campaignId: clearing.campaignId, at: clearing.at } } : marker);
}

/**
 * Records a scan-hit stop. A campaign's marker not yet cleared stands, with the first stop's rules and time. Throws when the markers cannot
 * be read or written, so the caller can hold the stop itself.
 */
export function recordCloudCheckStopMarker(root: string, marker: { campaignId: string; rules: readonly CloudCheckStopRule[]; stoppedAt: string }): void {
  const current = readCloudCheckStopMarkers(root);
  if (current.status === "unreadable") throw new Error("cloud_check_stop_markers_unreadable");
  const markers = current.status === "read" ? current.markers : [];
  if (markers.some(held => held.campaignId === marker.campaignId && held.cleared === undefined)) return;
  writeMarkers(root, [...markers, { campaignId: marker.campaignId, rules: [...new Set(marker.rules)].sort(), stoppedAt: marker.stoppedAt }]);
}

/** Notes a clearing in each marker it applies to (see clearedCloudCheckStopMarkers) and returns how many. Throws when it cannot write them. */
export function clearCloudCheckStopMarkers(root: string, clearing: CloudCheckStopClearing): number {
  const current = readCloudCheckStopMarkers(root);
  if (current.status !== "read") return 0;
  const next = clearedCloudCheckStopMarkers(current.markers, clearing);
  const cleared = next.filter((marker, index) => marker !== current.markers[index]).length;
  if (cleared) writeMarkers(root, next);
  return cleared;
}

function writeMarkers(root: string, markers: CloudCheckStopMarker[]): void {
  // Only what the reader accepts is written: a marker it would refuse throws here instead.
  const file = MarkersFileSchema.parse({ version: 1, markers });
  writeFileAtomically(join(root, CLOUD_CHECK_STOP_MARKER_FILE), `${JSON.stringify(file)}\n`);
}

/**
 * The doctor's view of the markers (the coordinator's decision of 2026-12-06), read without writing, with or without the check's profile.
 * `profile`, when the profile is set, is its campaign and, when its ledger shows no stop as the doctor reads it, `since`: when the ledger
 * first recorded the campaign, or now for a ledger that will record it at the app's next launch. `checkRefused` then says whether the
 * markers would refuse the check once that launch has noted any clearing.
 */
export interface CloudCheckStopMarkerReport {
  status: "absent" | "stopped" | "cleared" | "unreadable";
  reason: string;
  markers?: CloudCheckStopMarker[];
  checkRefused?: boolean;
}
export function inspectCloudCheckStopMarkers(root: string, profile?: { campaignId: string; since?: string }): CloudCheckStopMarkerReport {
  const read = readCloudCheckStopMarkers(root), refused = (value: boolean) => profile ? { checkRefused: value } : {};
  if (read.status === "absent") return { status: "absent", reason: "No scan-hit stop is recorded in this data folder.", ...refused(false) };
  if (read.status === "unreadable") return { status: "unreadable", ...refused(true),
    reason: "The data folder's cloud-check stop markers cannot be read, so the app refuses every cloud call, a consultation's included, until the file is repaired." };
  const markers = read.markers, open = markers.filter(marker => marker.cleared === undefined);
  const own = profile !== undefined && markers.some(marker => marker.campaignId === profile.campaignId);
  const since = !own ? profile?.since : undefined, kept = open.filter(marker => since === undefined || !clears(marker, { campaignId: profile!.campaignId, since }));
  const stopped = open.length ? `A scan hit stopped every cloud call, a consultation's included, under ${open.map(marker => `campaign ${marker.campaignId}`).join(", ")}. ` +
    (!kept.length ? "The profile names a new campaign whose ledger shows no stop, so the app notes the clearing when it next starts."
      : kept.length < open.length ? `The profile's campaign was first recorded after some of these stops, so the app clears those when it next starts; ${kept.map(marker => `campaign ${marker.campaignId}`).join(", ")} still hold${kept.length === 1 ? "s" : ""}. Only a launch whose profile names a campaign first recorded after a stop, with its allocation reserved in the program ledger first and no stop in its ledger, clears it.`
      : "Only a launch whose profile names a new campaign, first recorded after the stop, with its allocation reserved in the program ledger first and no stop in its ledger, clears it.")
    : "Every scan-hit stop recorded in this data folder is cleared.";
  const campaign = own ? ` The profile names campaign ${profile!.campaignId}, which a scan hit stopped here, so the app refuses its checks: name a new campaign.` : "";
  return { status: open.length ? "stopped" : "cleared", reason: `${stopped}${campaign}`, markers, ...refused(own || kept.length > 0) };
}
