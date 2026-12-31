const path = require("node:path");
const fs = require("node:fs");
const Database = require("better-sqlite3");
const { Client, GatewayIntentBits, Events, SlashCommandBuilder, ChannelType, PermissionFlagsBits, EmbedBuilder, MessageFlags, REST, Routes } = require("discord.js");

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID = "", DATA_DIR = "./data" } = process.env;
if (!DISCORD_TOKEN || !CLIENT_ID) throw new Error("Set DISCORD_TOKEN and CLIENT_ID in the host's secret variables.");

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, "meme-bot.sqlite"));
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS guild_config (
 guild_id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, role_id TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 0, interval_seconds INTEGER NOT NULL DEFAULT 600,
 categories TEXT NOT NULL DEFAULT '["dank","funny","relatable","gaming"]', last_post_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS seen_posts (post_id TEXT PRIMARY KEY, subreddit TEXT NOT NULL, seen_at INTEGER NOT NULL);
`);

const SOURCES = { dank: ["dankmemes"], funny: ["memes"], relatable: ["me_irl"], gaming: ["gamingmemes"] };
const validCategories = Object.keys(SOURCES);
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const command = new SlashCommandBuilder().setName("meme").setDescription("Control Aura Memer.")
 .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
 .addSubcommand(s => s.setName("setup").setDescription("Choose posting channel and ping role.")
  .addChannelOption(o => o.setName("channel").setDescription("Meme channel").addChannelTypes(ChannelType.GuildText).setRequired(true))
  .addRoleOption(o => o.setName("role").setDescription("Role pinged on every meme").setRequired(true)))
 .addSubcommand(s => s.setName("start").setDescription("Start automatic posting."))
 .addSubcommand(s => s.setName("stop").setDescription("Pause automatic posting."))
 .addSubcommand(s => s.setName("speed").setDescription("Set interval in seconds (60–86400).")
  .addIntegerOption(o => o.setName("seconds").setDescription("Seconds between memes").setMinValue(60).setMaxValue(86400).setRequired(true)))
 .addSubcommand(s => s.setName("categories").setDescription("Choose categories, comma-separated.")
  .addStringOption(o => o.setName("list").setDescription("dank,funny,relatable,gaming").setMaxLength(100).setRequired(true)))
 .addSubcommand(s => s.setName("status").setDescription("Show settings."))
 .addSubcommand(s => s.setName("test").setDescription("Post one test meme."));
const commands = [command.toJSON()];
const reply = content => ({ content, flags: MessageFlags.Ephemeral });

function shuffle(a) { const x = [...a]; for (let i=x.length-1;i>0;i--) { const j=Math.floor(Math.random()*(i+1)); [x[i],x[j]]=[x[j],x[i]]; } return x; }
function directImage(s) { try { const u=new URL(s); return u.protocol==="https:" && /\.(jpe?g|png|gif|webp)$/i.test(u.pathname); } catch { return false; } }

async function findMeme(categories) {
 const subs = shuffle([...new Set(categories.flatMap(c => SOURCES[c] || []))]);
 for (const sub of subs) {
  try {
   const res = await fetch(`https://www.reddit.com/r/${sub}/hot.json?limit=60`, { headers: { "User-Agent":"AuraMemer/1.0 (Discord meme bot)" }, signal: AbortSignal.timeout(10000) });
   if (!res.ok) continue;
   const data = await res.json();
   const posts = (data?.data?.children || []).map(x=>x.data).filter(p => p?.id && p.over_18===false && p.spoiler!==true && p.is_video!==true && p.post_hint==="image" && !p.removed_by_category && directImage(p.url_overridden_by_dest || p.url) && !db.prepare("SELECT 1 FROM seen_posts WHERE post_id=?").get(p.id));
   if (posts.length) { const p=shuffle(posts)[0]; return { id:p.id, title:p.title.slice(0,250), image:p.url_overridden_by_dest||p.url, sub, permalink:`https://www.reddit.com${p.permalink}` }; }
  } catch (e) { console.warn("Reddit fetch failed:", e.message); }
 }
 return null;
}

async function postMeme(guildId, force=false) {
 const cfg=db.prepare("SELECT * FROM guild_config WHERE guild_id=?").get(guildId);
 if (!cfg) return {ok:false,message:"Run /meme setup first."};
 if (!force && !cfg.enabled) return {ok:false,message:"Posting is paused."};
 let categories; try { categories=JSON.parse(cfg.categories); } catch { categories=validCategories; }
 const meme=await findMeme(categories);
 if (!meme) return {ok:false,message:"No fresh image meme found; I'll retry later."};
 const channel=await client.channels.fetch(cfg.channel_id).catch(()=>null);
 if (!channel?.isTextBased() || typeof channel.send!=="function") return {ok:false,message:"Cannot access configured channel; check permissions."};
 const embed=new EmbedBuilder().setTitle(meme.title).setURL(meme.permalink).setImage(meme.image).setFooter({text:`r/${meme.sub} • Reddit`});
 await channel.send({content:`<@&${cfg.role_id}>`,embeds:[embed],allowedMentions:{parse:[],roles:[cfg.role_id]}});
 const now=Math.floor(Date.now()/1000);
 db.prepare("INSERT OR IGNORE INTO seen_posts VALUES (?,?,?)").run(meme.id,meme.sub,now);
 db.prepare("UPDATE guild_config SET last_post_at=? WHERE guild_id=?").run(now,guildId);
 db.prepare("DELETE FROM seen_posts WHERE seen_at < ?").run(now-30*86400);
 return {ok:true,message:"Posted one meme."};
}

async function handle(i) {
 if (!i.inGuild()) return i.reply(reply("Use this command in your server."));
 if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply(reply("Manage Server permission is required."));
 const sub=i.options.getSubcommand(), gid=i.guildId;
 if (sub==="setup") {
  const ch=i.options.getChannel("channel",true), role=i.options.getRole("role",true);
  db.prepare(`INSERT INTO guild_config (guild_id,channel_id,role_id) VALUES (?,?,?)
   ON CONFLICT(guild_id) DO UPDATE SET channel_id=excluded.channel_id,role_id=excluded.role_id`).run(gid,ch.id,role.id);
  return i.reply(reply(`Saved. Posting to <#${ch.id}> and pinging <@&${role.id}>. Use /meme start when ready.`));
 }
 const cfg=db.prepare("SELECT * FROM guild_config WHERE guild_id=?").get(gid);
 if (!cfg) return i.reply(reply("Run /meme setup first."));
 if (sub==="start") { db.prepare("UPDATE guild_config SET enabled=1,last_post_at=0 WHERE guild_id=?").run(gid); return i.reply(reply("Automatic posting started.")); }
 if (sub==="stop") { db.prepare("UPDATE guild_config SET enabled=0 WHERE guild_id=?").run(gid); return i.reply(reply("Automatic posting paused.")); }
 if (sub==="speed") { const n=i.options.getInteger("seconds",true); db.prepare("UPDATE guild_config SET interval_seconds=? WHERE guild_id=?").run(n,gid); return i.reply(reply(`Interval set to ${n} seconds.`)); }
 if (sub==="categories") {
  const a=[...new Set(i.options.getString("list",true).toLowerCase().split(",").map(x=>x.trim()).filter(Boolean))];
  if (!a.length || a.some(x=>!validCategories.includes(x))) return i.reply(reply("Use one or more: dank, funny, relatable, gaming."));
  db.prepare("UPDATE guild_config SET categories=? WHERE guild_id=?").run(JSON.stringify(a),gid);
  return i.reply(reply(`Categories saved: ${a.join(", ")}.`));
 }
 if (sub==="status") return i.reply(reply(`**Aura Memer: ${cfg.enabled?"ON":"PAUSED"}**\nChannel: <#${cfg.channel_id}>\nRole: <@&${cfg.role_id}>\nInterval: ${cfg.interval_seconds}s\nCategories: ${JSON.parse(cfg.categories).join(", ")}`));
 if (sub==="test") { await i.deferReply({flags:MessageFlags.Ephemeral}); const r=await postMeme(gid,true); return i.editReply(r.message); }
}

client.once(Events.ClientReady, async c => {
 console.log(`Aura Memer logged in as ${c.user.tag}`);
 const rest=new REST({version:"10"}).setToken(DISCORD_TOKEN);
 try { await rest.put(GUILD_ID?Routes.applicationGuildCommands(CLIENT_ID,GUILD_ID):Routes.applicationCommands(CLIENT_ID),{body:commands}); console.log("Slash commands registered."); } catch(e) { console.error("Command registration failed:",e); }
 const tick=async()=>{ try { const now=Math.floor(Date.now()/1000); for (const cfg of db.prepare("SELECT * FROM guild_config WHERE enabled=1").all()) if (!cfg.last_post_at || now>=cfg.last_post_at+cfg.interval_seconds) { try { const r=await postMeme(cfg.guild_id); if(!r.ok) console.log(r.message); } catch(e){console.error("Post failed:",e);} } } finally { setTimeout(tick,15000).unref(); } };
 tick();
});
client.on(Events.InteractionCreate, i=>{ if(i.isChatInputCommand()&&i.commandName==="meme") handle(i).catch(async e=>{console.error(e); const m="Command failed; check bot logs and permissions."; if(i.deferred||i.replied) await i.followUp(reply(m)).catch(()=>{}); else await i.reply(reply(m)).catch(()=>{}); }); });
client.login(DISCORD_TOKEN).catch(e=>{console.error("Discord login failed:",e);process.exit(1);});
