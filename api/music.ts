import { timingSafeEqual } from "node:crypto";
import type { Telegraf } from "telegraf";
import type { AppConfig } from "../src/config.js";
import { describeTelegramFailure } from "../src/errors.js";
import { jsonError } from "../src/http.js";

export const config = { runtime: "nodejs", maxDuration: 10 };

async function load(): Promise<{
	appConfig: AppConfig;
	bot: Telegraf;
	share: typeof import("../src/share.js");
}> {
	const [configModule, botModule, share] = await Promise.all([
		import("../src/config.js"),
		import("../src/telegram.js"),
		import("../src/share.js"),
	]);
	return {
		appConfig: configModule.getConfig(),
		bot: botModule.getBot(),
		share,
	};
}

function secretMatches(provided: string | null, expected: string): boolean {
	if (!provided) return false;
	const providedBuffer = Buffer.from(provided);
	const expectedBuffer = Buffer.from(expected);
	if (providedBuffer.length !== expectedBuffer.length) return false;
	return timingSafeEqual(providedBuffer, expectedBuffer);
}

function trackFromBody(body: unknown): string | null {
	if (!body || typeof body !== "object") return null;
	const track = (body as { track?: unknown }).track;
	if (typeof track !== "string") return null;
	const trimmed = track.trim();
	return trimmed.length > 0 ? trimmed : null;
}

export async function POST(request: Request): Promise<Response> {
	let appConfig: AppConfig;
	let bot: Telegraf;
	let share: Awaited<ReturnType<typeof load>>["share"];
	try {
		({ appConfig, bot, share } = await load());
	} catch (err) {
		return jsonError(err);
	}

	const channelId = appConfig.music.channelId;
	const webhookSecret = appConfig.music.webhookSecret;
	if (!channelId || !webhookSecret) {
		return Response.json(
			{
				error:
					"Music webhook is not configured: set TELEGRAM_MUSIC_CHANNEL_ID and MUSIC_WEBHOOK_SECRET",
			},
			{ status: 500 },
		);
	}

	const providedSecret = request.headers.get("x-webhook-secret");
	if (!secretMatches(providedSecret, webhookSecret)) {
		return new Response("unauthorized", { status: 401 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return Response.json({ error: "Invalid JSON body" }, { status: 400 });
	}

	const track = trackFromBody(body);
	if (!track) {
		return Response.json(
			{ error: 'Body must be JSON with non-empty string field "track"' },
			{ status: 400 },
		);
	}

	try {
		await share.sendTextToChannel(bot.telegram, channelId, track);
	} catch (err) {
		console.error("music webhook post failed:", err);
		return Response.json(
			{
				error: "Failed to post track to Telegram",
				detail: describeTelegramFailure(err, `канал ${channelId}`),
			},
			{ status: 500 },
		);
	}

	return Response.json({ ok: true });
}
