import "dotenv/config";

export type Button = { label: string; url: string };

export type AppConfig = {
	telegram: {
		token: string;
		channelId: string;
		allowedUserIds: number[];
		webhookSecret?: string;
		replyToAuthor: boolean;
	};
	discord: {
		streamOnlineWebhookUrl?: string;
		postsWebhookUrl?: string;
	};
	twitch: {
		clientId: string;
		clientSecret: string;
		broadcasterUserId: string;
		eventSubSecret: string;
	};
	music: {
		channelId?: string;
		webhookSecret?: string;
	};
	baseUrl: string;
	buttons: Button[];
	templates: {
		streamOnline: string;
	};
};

let cached: AppConfig | null = null;

export function getConfig(): AppConfig {
	if (!cached) {
		cached = buildConfig();
	}
	return cached;
}

function requiredEnv(name: string): string {
	const value = process.env[name];
	if (!value) {
		throw new Error(`Missing required env variable: ${name}`);
	}
	return value;
}

function parseUserIds(raw: string | undefined): number[] {
	if (!raw) throw new Error("Missing required env variable: ALLOWED_USER_IDS");
	return raw
		.split(",")
		.map((id) => Number(id.trim()))
		.filter((id) => Number.isFinite(id));
}

const buttons: Button[] = [
	{ label: "Twitch", url: "https://www.twitch.tv/ku6epxboctuk" },
	{ label: "Чатик", url: "https://t.me/Ku6epXBOCTuK_chat" },
	{ label: "GitHub", url: "https://github.com/Ku6epXBOCTuK" },
	{ label: "Мой сайт", url: "https://ku6epxboctuk.is-a.dev/" },
];

function buildConfig(): AppConfig {
	const baseUrl = requiredEnv("PUBLIC_BASE_URL").replace(/\/+$/, "");

	return {
		telegram: {
			token: requiredEnv("TELEGRAM_BOT_TOKEN"),
			channelId: requiredEnv("TELEGRAM_CHANNEL_ID"),
			allowedUserIds: parseUserIds(process.env.ALLOWED_USER_IDS),
			webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET,
			replyToAuthor: process.env.REPLY_TO_AUTHOR !== "false",
		},
		discord: {
			streamOnlineWebhookUrl:
				process.env.DISCORD_STREAM_ONLINE_WEBHOOK_URL?.trim() || undefined,
			postsWebhookUrl:
				process.env.DISCORD_POSTS_WEBHOOK_URL?.trim() || undefined,
		},
		twitch: {
			clientId: requiredEnv("TWITCH_CLIENT_ID"),
			clientSecret: requiredEnv("TWITCH_CLIENT_SECRET"),
			broadcasterUserId: requiredEnv("TWITCH_BROADCASTER_USER_ID"),
			eventSubSecret: requiredEnv("EVENTSUB_SECRET"),
		},
		music: {
			channelId: process.env.TELEGRAM_MUSIC_CHANNEL_ID?.trim() || undefined,
			webhookSecret: process.env.MUSIC_WEBHOOK_SECRET?.trim() || undefined,
		},
		baseUrl,
		buttons,
		templates: {
			streamOnline: "🎬 {channel} запустила стрим, не пропусти!\n\n{title}",
		},
	};
}
