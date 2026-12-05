//! Weekly recap card renderer (decisions/2026-10-07-lucky-render-rust-sidecar.md).

pub mod cover;
pub mod health;
pub mod metrics;
pub mod server;

use std::sync::Arc;

use resvg::{tiny_skia, usvg};
use schemars::JsonSchema;
use serde::Deserialize;
use unicode_normalization::UnicodeNormalization;
use unicode_segmentation::UnicodeSegmentation;
use unicode_width::UnicodeWidthStr;

pub const WIDTH: u32 = 1200;
pub const HEIGHT: u32 = 1440;

/// Mirrors `RecapPayload` in packages/shared/src/services/weeklyRecap.ts.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecapPayload {
    /// Must equal 1.
    #[schemars(extend("const" = 1))]
    pub schema_version: u32,
    pub guild_id: String,
    pub from: String,
    pub to: String,
    #[schemars(range(max = 4_294_967_295u32))]
    pub plays: u32,
    #[schemars(range(max = 4_294_967_295u32))]
    pub skips: u32,
    #[schemars(range(max = 4_294_967_295u32))]
    pub autoplay_plays: u32,
    #[schemars(range(max = 18_446_744_073_709_551_615u64))]
    pub listened_seconds: u64,
    /// Only the first 25 are used.
    pub top_tracks: Vec<TopTrack>,
    pub top_artists: Vec<TopArtist>,
    /// Optional label over the wordmark, such as the yearly retrospective's
    /// title. Absent, the card reads WEEKLY RECAP.
    #[serde(default)]
    pub heading: Option<String>,
    /// Optional story card: when set, the card is the yearly retrospective's
    /// main slide (big number, #1 song with its cover, persona, top artists)
    /// instead of the cover grid. The #1 song is `topTracks[0]`.
    #[serde(default)]
    pub hero: Option<HeroCard>,
    /// Optional sound card: when set (and `hero` is not), the card is the
    /// yearly retrospective's genres, album of the year and artist photos.
    /// The artists are `topArtists` with their `photo`.
    #[serde(default)]
    pub sound: Option<SoundCard>,
    /// Optional playlist card: when set (and `hero` and `sound` are not), the
    /// card is the server playlist's cover: a 2x2 mosaic of the first four
    /// covers, the server's name, a few numbers and the numbered tracklist.
    /// The tracks are `topTracks`, `plays` being how many times each was asked
    /// for and `likes` its 👍.
    #[serde(default)]
    pub playlist: Option<PlaylistCard>,
}

/// Text of the playlist card, already localized by the bot.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlaylistCard {
    /// The server's name.
    pub name: String,
    /// Small label over the name, such as "THE SERVER'S FAVORITES".
    pub kicker: String,
    /// Up to three numbers beside the mosaic.
    #[serde(default)]
    pub stats: Vec<HeroStat>,
    /// Label over the tracklist.
    pub tracks_label: String,
}

/// Text and data of the sound card, already localized by the bot.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SoundCard {
    pub genres_label: String,
    /// Up to three, with their share of plays in percent.
    #[serde(default)]
    pub genres: Vec<SoundGenre>,
    pub album_label: String,
    #[serde(default)]
    pub album: Option<SoundAlbum>,
    pub artists_label: String,
    pub plays_label: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SoundGenre {
    pub name: String,
    #[schemars(range(max = 100))]
    pub percent: u32,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SoundAlbum {
    pub title: String,
    pub artist: String,
    #[schemars(range(max = 4_294_967_295u32))]
    pub plays: u32,
    /// Same rules as a track cover.
    #[serde(default)]
    pub cover: Option<String>,
}

/// Text of the story card, already localized by the bot.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HeroCard {
    /// The headline number, such as "132H".
    pub big_value: String,
    pub big_label: String,
    /// Up to two smaller numbers beside the headline one.
    #[serde(default)]
    pub side_stats: Vec<HeroStat>,
    pub top_label: String,
    pub plays_label: String,
    pub persona_title: String,
    pub persona_line: String,
    pub artists_label: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HeroStat {
    pub value: String,
    pub label: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TopTrack {
    pub title: String,
    pub author: String,
    #[schemars(range(max = 4_294_967_295u32))]
    pub plays: u32,
    /// Optional standard base64 PNG or JPEG: at most 64 KB decoded and
    /// 1024x1024 pixels. An invalid cover is dropped, the card still renders.
    #[serde(default)]
    pub cover: Option<String>,
    /// 👍 the track got; only the playlist card shows it.
    #[serde(default)]
    #[schemars(range(max = 4_294_967_295u32))]
    pub likes: u32,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TopArtist {
    pub name: String,
    #[schemars(range(max = 4_294_967_295u32))]
    pub plays: u32,
    /// Optional photo for the sound card, same rules as a track cover.
    #[serde(default)]
    pub photo: Option<String>,
}

/// Most tracks the card can show (a 5x5 grid).
pub const MAX_TRACKS: usize = 25;

#[derive(Debug)]
pub enum RenderError {
    Svg(usvg::Error),
    Pixmap,
    Encode(String),
}

/// Families the card needs; a missing one silently falls back to a wrong face.
const REQUIRED_FAMILIES: [&str; 7] = [
    "Manrope",
    "Dela Gothic One",
    "Noto Sans SC",
    "Noto Sans Arabic",
    "Noto Sans Hebrew",
    "Noto Emoji",
    "Noto Sans",
];

/// Loads the bundled fonts once; the database is shared by every render.
/// Fails when the directory holds no usable face, so a bad image dies at boot.
pub fn font_db(font_dir: &std::path::Path) -> Result<Arc<usvg::fontdb::Database>, String> {
    let mut db = usvg::fontdb::Database::new();
    let entries = std::fs::read_dir(font_dir)
        .map_err(|e| format!("cannot read font dir {}: {e}", font_dir.display()))?;
    let mut paths: Vec<_> = entries.filter_map(|e| e.ok().map(|e| e.path())).collect();
    // usvg picks a glyph fallback from the first loaded face that has the
    // character. Dela Gothic One carries kana and kanji but is far heavier
    // than Manrope, so it loads last and the Noto faces win the fallback.
    paths.sort_by_key(|p| {
        (
            p.file_name().is_some_and(|n| n == "DelaGothicOne.ttf"),
            p.clone(),
        )
    });
    for path in paths {
        if path.extension().is_some_and(|x| x == "ttf") {
            let data = std::fs::read(&path)
                .map_err(|e| format!("cannot read font {}: {e}", path.display()))?;
            db.load_font_data(data);
        }
    }
    if db.is_empty() {
        return Err(format!("no font faces in {}", font_dir.display()));
    }
    let missing: Vec<&str> = REQUIRED_FAMILIES
        .iter()
        .copied()
        .filter(|want| {
            !db.faces()
                .any(|f| f.families.iter().any(|(name, _)| name == want))
        })
        .collect();
    if !missing.is_empty() {
        return Err(format!(
            "missing font families in {}: {}",
            font_dir.display(),
            missing.join(", ")
        ));
    }
    db.set_sans_serif_family("Manrope");
    Ok(Arc::new(db))
}

/// JPEG at quality 90: the collage is mostly photos, where PNG costs about
/// 70% of the render time and five times the bytes.
pub fn render_jpeg(
    recap: &RecapPayload,
    fontdb: Arc<usvg::fontdb::Database>,
) -> Result<Rendered, RenderError> {
    let (pixmap, covers_dropped) = rasterize(recap, fontdb)?;
    // The card is fully opaque, so premultiplied RGBA equals straight RGBA.
    let mut out = Vec::new();
    jpeg_encoder::Encoder::new(&mut out, 90)
        .encode(
            pixmap.data(),
            WIDTH as u16,
            HEIGHT as u16,
            jpeg_encoder::ColorType::Rgba,
        )
        .map_err(|e| RenderError::Encode(e.to_string()))?;
    Ok(Rendered {
        jpeg: out,
        covers_dropped,
    })
}

pub struct Rendered {
    pub jpeg: Vec<u8>,
    /// Covers rejected by validation; their tiles show the placeholder.
    pub covers_dropped: usize,
}

fn rasterize(
    recap: &RecapPayload,
    fontdb: Arc<usvg::fontdb::Database>,
) -> Result<(tiny_skia::Pixmap, usize), RenderError> {
    let (svg, dropped) = build_svg_counted(recap);
    let opt = usvg::Options {
        fontdb,
        ..usvg::Options::default()
    };
    let tree = usvg::Tree::from_str(&svg, &opt).map_err(RenderError::Svg)?;
    let mut pixmap = tiny_skia::Pixmap::new(WIDTH, HEIGHT).ok_or(RenderError::Pixmap)?;
    resvg::render(&tree, tiny_skia::Transform::default(), &mut pixmap.as_mut());
    Ok((pixmap, dropped))
}

/// Raw text to a safe, bounded slot value. Order matters: sanitize and
/// truncate the raw string, escape last, so an entity is never split.
/// The value is wrapped in a first-strong isolate (FSI ... PDI) so an RTL
/// name cannot flip the direction of the numbers around it.
pub fn slot(raw: &str, max_width: usize) -> String {
    format!(
        "\u{2068}{}\u{2069}",
        escape(&truncate(&sanitize(raw), max_width))
    )
}

/// Raw characters read per slot; the rest is cut before any normalization so
/// a hostile string cannot make later stages do unbounded work.
const MAX_RAW_CHARS: usize = 512;

pub fn sanitize(raw: &str) -> String {
    raw.chars()
        .take(MAX_RAW_CHARS)
        .nfc()
        .filter_map(|c| match c {
            '\t' | '\n' | '\r' => Some(' '),
            '\u{0}'..='\u{1f}' | '\u{7f}'..='\u{9f}' => None,
            '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' => None,
            '\u{fffe}' | '\u{ffff}' => None,
            // Zero-width format characters (ZWJ U+200D stays for emoji).
            '\u{200b}' | '\u{200c}' | '\u{200e}' | '\u{200f}' => None,
            '\u{61c}' | '\u{34f}' => None,
            '\u{2060}'..='\u{2064}' | '\u{feff}' => None,
            c => Some(c),
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Cuts on a grapheme boundary so a slot never exceeds `max_width` columns
/// (wide CJK counts 2). Adds an ellipsis when it cuts.
pub fn truncate(text: &str, max_width: usize) -> String {
    // Bound by grapheme count too: zero-width graphemes still cost shaping.
    let fits = text.graphemes(true).take(max_width + 1).count() <= max_width;
    if fits && text.width() <= max_width {
        return text.to_string();
    }
    let mut out = String::new();
    let mut used = 0;
    for g in text.graphemes(true) {
        let w = g.width().max(1);
        if used + w > max_width.saturating_sub(1) {
            break;
        }
        used += w;
        out.push_str(g);
    }
    out.push('…');
    out
}

pub fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            c => out.push(c),
        }
    }
    out
}

// Brand type (DESIGN.md): the LUCKY wordmark is vector paths, never a font;
// Dela Gothic One for eyebrows, numbers, katakana and the URL; Manrope for
// running text. Noto covers the scripts the brand fonts lack.
const FALLBACK: &str = "Noto Sans SC, Noto Sans Arabic, Noto Sans Hebrew, Noto Emoji, Noto Sans";
const PURPLE: &str = "#52387B";
const INK: &str = "#211D2E";
const VERMILION: &str = "#B83A24";
const GOLD: &str = "#C9922E";
const CREAM: &str = "#F3E6CB";
/// The one stroke weight of the card.
const LINE: usize = 4;
const MARGIN: usize = 40;
const HEADER: usize = 256;
/// LUCKY wordmark paths (branding/source/wordmark.svg, 2180x540 viewBox).
const WORDMARK: &str = include_str!("../assets/wordmark-paths.frag");
/// App icon (cat head in an Edo purple disc), pre-downscaled to 160 px.
const ICON_PNG: &[u8] = include_bytes!("../assets/lucky-icon-160.png");

fn icon_data_url() -> &'static str {
    use base64::Engine;
    static URL: std::sync::LazyLock<String> = std::sync::LazyLock::new(|| {
        format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(ICON_PNG)
        )
    });
    &URL
}

/// Rounded share of autoplay plays; u64 so no u32 input can overflow.
fn autoplay_percent(autoplay: u32, plays: u32) -> u64 {
    (u64::from(autoplay) * 100 + u64::from(plays) / 2)
        .checked_div(u64::from(plays))
        .unwrap_or(0)
}

/// Tapmusic-style collage: retro print header with the week's numbers, then
/// the top tracks' covers in the largest full square grid the week fills (5x5
/// down to one tile), each in a single ink frame.
pub fn build_svg(r: &RecapPayload) -> String {
    build_svg_counted(r).0
}

/// Like [`build_svg`], also returning how many drawn covers were rejected.
pub fn build_svg_counted(r: &RecapPayload) -> (String, usize) {
    if let Some(hero) = &r.hero {
        return build_hero_svg(r, hero);
    }
    if let Some(sound) = &r.sound {
        return build_sound_svg(r, sound);
    }
    if let Some(playlist) = &r.playlist {
        return build_playlist_svg(r, playlist);
    }
    let mut dropped = 0;
    let hours = r.listened_seconds / 3600;
    let minutes = (r.listened_seconds % 3600) / 60;
    let autoplay = autoplay_percent(r.autoplay_plays, r.plays);
    let w = WIDTH as usize;
    let right = w - MARGIN;
    let icon = icon_data_url();

    let mut s = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" font-family="Manrope, {FALLBACK}">
<rect width="100%" height="100%" fill="{CREAM}"/>
<image x="{MARGIN}" y="30" width="150" height="150" href="{icon}"/>
<text x="224" y="52" font-family="Dela Gothic One" font-size="20" letter-spacing="2" fill="{VERMILION}">{}</text>
<text x="{right}" y="52" font-size="22" font-weight="600" text-anchor="end" fill="{INK}">{}</text>
<g transform="translate(224,64) scale(0.11)">{WORDMARK}</g>
<text x="226" y="156" font-family="Dela Gothic One" font-size="26" letter-spacing="3" fill="{PURPLE}">ラッキー</text>
"##,
        r.heading
            .as_deref()
            .map_or_else(|| "WEEKLY RECAP".to_string(), |h| slot(h, 28)),
        slot(&format!("{} → {}", date(&r.from), date(&r.to)), 40),
    );

    let stats = [
        (r.plays.to_string(), format!("PLAYS · {} SKIPPED", r.skips)),
        (format!("{hours}H {minutes}M"), "LISTENED".to_string()),
        (format!("{autoplay}%"), "AUTOPLAY".to_string()),
    ];
    for ((value, label), x) in stats.iter().zip([224, 520, 850]) {
        s.push_str(&format!(
            r##"<text x="{x}" y="198" font-family="Dela Gothic One" font-size="36" fill="{INK}">{}</text><text x="{x}" y="222" font-size="15" font-weight="600" letter-spacing="1" fill="{INK}">{}</text>
"##,
            slot(value, 10),
            slot(label, 24)
        ));
    }
    s.push_str(&format!(
        r##"<rect x="{MARGIN}" y="{}" width="{}" height="{LINE}" fill="{INK}"/>
"##,
        HEADER - 18 - LINE / 2,
        w - 2 * MARGIN
    ));

    let n = r.top_tracks.len().min(MAX_TRACKS);
    let side = (1..=5).rev().find(|k| n >= k * k).unwrap_or(1);
    let tile = (w - 2 * MARGIN) / side;
    let gx = (w - tile * side) / 2;
    let (title_px, author_px) = ((tile / 11).min(52), (tile / 15).min(34));
    let rank_r = (tile / 9).min(56);
    let pad = (tile / 40).max(8);
    let band = pad * 3 + title_px + author_px;
    let avail = (tile - 2 * pad) as f32;
    let title_w = (avail / (title_px as f32 * 0.6)) as usize;
    // The play count sits right-aligned on the author line; keep room for it.
    let author_w = ((avail - author_px as f32 * 3.0) / (author_px as f32 * 0.56)) as usize;
    for (i, t) in r.top_tracks.iter().take(side * side).enumerate() {
        let x = gx + (i % side) * tile;
        let y = HEADER + (i / side) * tile;
        let cover = t.cover.as_deref().and_then(|c| {
            let url = cover::data_url(c);
            dropped += usize::from(url.is_none());
            url
        });
        match cover {
            Some(url) => s.push_str(&format!(
                r#"<image x="{x}" y="{y}" width="{tile}" height="{tile}" preserveAspectRatio="xMidYMid slice" href="{url}"/>"#
            )),
            None => s.push_str(&format!(
                r##"<rect x="{x}" y="{y}" width="{tile}" height="{tile}" fill="{CREAM}"/><circle class="sun" cx="{}" cy="{}" r="{}" fill="{PURPLE}"/>"##,
                x + tile / 2,
                y + (tile - band) / 2,
                tile / 10
            )),
        }
        let band_y = y + tile - band;
        let rank = i + 1;
        let rank_px = if rank >= 10 {
            rank_r * 4 / 5
        } else {
            rank_r * 11 / 10
        };
        let (cx, cy) = (x + pad + rank_r, y + pad + rank_r);
        s.push_str(&format!(
            r##"
<rect x="{x}" y="{band_y}" width="{tile}" height="{band}" fill="{CREAM}"/><rect x="{x}" y="{band_y}" width="{tile}" height="{LINE}" fill="{INK}"/>
<circle cx="{cx}" cy="{cy}" r="{rank_r}" fill="{PURPLE}" stroke="{INK}" stroke-width="{LINE}"/><text x="{cx}" y="{}" font-family="Dela Gothic One" font-size="{rank_px}" text-anchor="middle" fill="{CREAM}">{rank}</text>
<text x="{}" y="{}" font-size="{title_px}" font-weight="600" fill="{INK}">{}</text>
<text x="{}" y="{}" font-size="{author_px}" font-weight="600" fill="{INK}">{}</text><text x="{}" y="{}" font-size="{author_px}" font-weight="600" text-anchor="end" fill="{INK}">×{}</text>
<rect x="{x}" y="{y}" width="{tile}" height="{tile}" fill="none" stroke="{INK}" stroke-width="{LINE}"/>
"##,
            cy + rank_px * 35 / 100,
            x + pad, band_y + pad + title_px - title_px / 8, slot(&t.title, title_w),
            x + pad, band_y + 2 * pad + title_px + author_px - author_px / 5, slot(&t.author, author_w),
            x + tile - pad, band_y + 2 * pad + title_px + author_px - author_px / 5, t.plays,
        ));
    }
    let foot_y = HEADER + tile * side + (HEIGHT as usize - HEADER - tile * side) / 2;
    s.push_str(&format!(
        r##"<circle cx="{}" cy="{}" r="9" fill="{GOLD}" stroke="{INK}" stroke-width="{LINE}"/><text x="{}" y="{}" font-family="Dela Gothic One" font-size="28" text-anchor="middle" fill="{PURPLE}">lucky.lucassantana.tech</text><circle cx="{}" cy="{}" r="9" fill="{GOLD}" stroke="{INK}" stroke-width="{LINE}"/>
</svg>"##,
        w / 2 - 270, foot_y,
        w / 2, foot_y + 10,
        w / 2 + 270, foot_y,
    ));
    (s, dropped)
}

/// The header every card shares: icon, eyebrow, wordmark and period.
fn header_svg(r: &RecapPayload, fallback_heading: &str) -> String {
    let right = WIDTH as usize - MARGIN;
    let icon = icon_data_url();
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" font-family="Manrope, {FALLBACK}">
<rect width="100%" height="100%" fill="{CREAM}"/>
<image x="{MARGIN}" y="30" width="150" height="150" href="{icon}"/>
<text x="224" y="52" font-family="Dela Gothic One" font-size="20" letter-spacing="2" fill="{VERMILION}">{}</text>
<text x="{right}" y="52" font-size="22" font-weight="600" text-anchor="end" fill="{INK}">{}</text>
<g transform="translate(224,64) scale(0.11)">{WORDMARK}</g>
<text x="226" y="156" font-family="Dela Gothic One" font-size="26" letter-spacing="3" fill="{PURPLE}">ラッキー</text>
<rect x="{MARGIN}" y="{}" width="{}" height="{LINE}" fill="{INK}"/>
"##,
        slot(r.heading.as_deref().unwrap_or(fallback_heading), 28),
        slot(&format!("{} → {}", date(&r.from), date(&r.to)), 40),
        200,
        WIDTH as usize - 2 * MARGIN,
    )
}

/// The yearly story card: one huge number, the #1 song with a large cover,
/// the server's persona on a purple band and the top five artists.
fn build_hero_svg(r: &RecapPayload, h: &HeroCard) -> (String, usize) {
    let mut dropped = 0;
    let w = WIDTH as usize;
    let right = w - MARGIN;
    let mut s = header_svg(r, "YEAR IN MUSIC");

    // Headline number, with up to two smaller ones on the right.
    s.push_str(&format!(
        r##"<text x="{MARGIN}" y="400" font-family="Dela Gothic One" font-size="168" fill="{VERMILION}">{}</text>
<text x="{}" y="452" font-size="30" font-weight="700" letter-spacing="2" fill="{INK}">{}</text>
"##,
        slot(&h.big_value, 8),
        MARGIN + 6,
        slot(&h.big_label, 34),
    ));
    for (i, stat) in h.side_stats.iter().take(2).enumerate() {
        let y = 300 + i * 120;
        s.push_str(&format!(
            r##"<text x="{right}" y="{y}" font-family="Dela Gothic One" font-size="64" text-anchor="end" fill="{PURPLE}">{}</text><text x="{right}" y="{}" font-size="22" font-weight="700" letter-spacing="1" text-anchor="end" fill="{INK}">{}</text>
"##,
            slot(&stat.value, 10),
            y + 34,
            slot(&stat.label, 26),
        ));
    }

    // The #1 song: a large framed cover and its name.
    let (cx, cy, cs) = (MARGIN, 500, 420);
    if let Some(top) = r.top_tracks.first() {
        let cover = top.cover.as_deref().and_then(|c| {
            let url = cover::data_url(c);
            dropped += usize::from(url.is_none());
            url
        });
        match cover {
            Some(url) => s.push_str(&format!(
                r#"<image x="{cx}" y="{cy}" width="{cs}" height="{cs}" preserveAspectRatio="xMidYMid slice" href="{url}"/>"#
            )),
            None => s.push_str(&format!(
                r##"<rect x="{cx}" y="{cy}" width="{cs}" height="{cs}" fill="{GOLD}"/><circle class="sun" cx="{}" cy="{}" r="{}" fill="{PURPLE}"/>"##,
                cx + cs / 2,
                cy + cs / 2,
                cs / 6
            )),
        }
        let tx = cx + cs + 40;
        s.push_str(&format!(
            r##"<rect x="{cx}" y="{cy}" width="{cs}" height="{cs}" fill="none" stroke="{INK}" stroke-width="{LINE}"/>
<circle cx="{}" cy="{}" r="44" fill="{PURPLE}" stroke="{INK}" stroke-width="{LINE}"/><text x="{}" y="{}" font-family="Dela Gothic One" font-size="48" text-anchor="middle" fill="{CREAM}">1</text>
<text x="{tx}" y="{}" font-family="Dela Gothic One" font-size="22" letter-spacing="2" fill="{VERMILION}">{}</text>
<text x="{tx}" y="{}" font-family="Dela Gothic One" font-size="50" fill="{INK}">{}</text>
<text x="{tx}" y="{}" font-family="Dela Gothic One" font-size="50" fill="{INK}">{}</text>
<text x="{tx}" y="{}" font-size="34" font-weight="600" fill="{INK}">{}</text>
<text x="{tx}" y="{}" font-family="Dela Gothic One" font-size="40" fill="{PURPLE}">×{} <tspan font-family="Manrope" font-size="26" font-weight="700">{}</tspan></text>
"##,
            cx + 64, cy + 64,
            cx + 64, cy + 82,
            cy + 60, slot(&h.top_label, 30),
            cy + 150, slot(&line(&top.title, 0), 18),
            cy + 210, slot(&line(&top.title, 1), 18),
            cy + 280, slot(&top.author, 30),
            cy + 380, top.plays, slot(&h.plays_label, 20),
        ));
    }

    // Persona band.
    let py = 960;
    s.push_str(&format!(
        r##"<rect x="{MARGIN}" y="{py}" width="{}" height="170" fill="{PURPLE}" stroke="{INK}" stroke-width="{LINE}"/>
<text x="{}" y="{}" font-family="Dela Gothic One" font-size="52" fill="{CREAM}">{}</text>
<text x="{}" y="{}" font-size="28" font-weight="600" fill="{CREAM}">{}</text>
"##,
        w - 2 * MARGIN,
        MARGIN + 36, py + 76, slot(&h.persona_title, 32),
        MARGIN + 36, py + 130, slot(&h.persona_line, 64),
    ));

    // Top artists in two columns.
    let ay = 1190;
    s.push_str(&format!(
        r##"<text x="{MARGIN}" y="{ay}" font-family="Dela Gothic One" font-size="22" letter-spacing="2" fill="{VERMILION}">{}</text>
"##,
        slot(&h.artists_label, 30),
    ));
    for (i, a) in r.top_artists.iter().take(5).enumerate() {
        let col = i / 3;
        let row = i % 3;
        let x = MARGIN + col * (w / 2);
        let y = ay + 50 + row * 50;
        s.push_str(&format!(
            r##"<text x="{x}" y="{y}" font-size="34" font-weight="700" fill="{INK}"><tspan font-family="Dela Gothic One" fill="{PURPLE}">{}</tspan>  {}</text>
"##,
            i + 1,
            slot(&a.name, 24),
        ));
    }

    let foot_y = 1404;
    s.push_str(&format!(
        r##"<circle cx="{}" cy="{}" r="9" fill="{GOLD}" stroke="{INK}" stroke-width="{LINE}"/><text x="{}" y="{}" font-family="Dela Gothic One" font-size="28" text-anchor="middle" fill="{PURPLE}">lucky.lucassantana.tech</text><circle cx="{}" cy="{}" r="9" fill="{GOLD}" stroke="{INK}" stroke-width="{LINE}"/>
</svg>"##,
        w / 2 - 270, foot_y,
        w / 2, foot_y + 10,
        w / 2 + 270, foot_y,
    ));
    (s, dropped)
}

/// A validated cover as an `<image>`, or `fallback` when it is missing or
/// rejected (counted in `dropped`).
fn framed_image(
    cover: Option<&str>,
    (x, y, size): (usize, usize, usize),
    clip: Option<&str>,
    fallback: String,
    dropped: &mut usize,
) -> String {
    let url = cover.and_then(|c| {
        let url = cover::data_url(c);
        *dropped += usize::from(url.is_none());
        url
    });
    let clip = clip.map_or_else(String::new, |id| format!(r#" clip-path="url(#{id})""#));
    match url {
        Some(url) => format!(
            r#"<image x="{x}" y="{y}" width="{size}" height="{size}" preserveAspectRatio="xMidYMid slice"{clip} href="{url}"/>"#
        ),
        None => fallback,
    }
}

/// The yearly sound card: the server's genres as bars, the album of the
/// year with its cover and the top five artists in round photos. A part
/// with no data is left out.
fn build_sound_svg(r: &RecapPayload, c: &SoundCard) -> (String, usize) {
    let mut dropped = 0;
    let w = WIDTH as usize;
    let right = w - MARGIN;
    let inner = w - 2 * MARGIN;
    let mut s = header_svg(r, "YEAR IN MUSIC");
    let mut y = 260;

    if !c.genres.is_empty() {
        s.push_str(&format!(
            r##"<text x="{MARGIN}" y="{}" font-family="Dela Gothic One" font-size="22" letter-spacing="2" fill="{VERMILION}">{}</text>
"##,
            y + 30,
            slot(&c.genres_label, 30),
        ));
        y += 50;
        for (g, color) in c.genres.iter().take(3).zip([VERMILION, PURPLE, GOLD]) {
            let pct = g.percent.min(100) as usize;
            let fill = (inner * pct / 100).max(LINE * 2);
            s.push_str(&format!(
                r##"<text x="{MARGIN}" y="{}" font-family="Dela Gothic One" font-size="46" fill="{INK}">{}</text><text x="{right}" y="{}" font-family="Dela Gothic One" font-size="46" text-anchor="end" fill="{color}">{pct}%</text>
<rect x="{MARGIN}" y="{}" width="{inner}" height="28" fill="{CREAM}" stroke="{INK}" stroke-width="{LINE}"/><rect x="{MARGIN}" y="{}" width="{fill}" height="28" fill="{color}" stroke="{INK}" stroke-width="{LINE}"/>
"##,
                y + 48,
                slot(&g.name, 26),
                y + 48,
                y + 64,
                y + 64,
            ));
            y += 104;
        }
        y += 20;
    }

    if let Some(album) = &c.album {
        let size = 320;
        let top = y + 50;
        let fallback = format!(
            r##"<rect x="{MARGIN}" y="{top}" width="{size}" height="{size}" fill="{GOLD}"/><circle class="sun" cx="{}" cy="{}" r="{}" fill="{PURPLE}"/>"##,
            MARGIN + size / 2,
            top + size / 2,
            size / 6
        );
        s.push_str(&format!(
            r##"<text x="{MARGIN}" y="{}" font-family="Dela Gothic One" font-size="22" letter-spacing="2" fill="{VERMILION}">{}</text>
"##,
            y + 30,
            slot(&c.album_label, 30),
        ));
        s.push_str(&framed_image(
            album.cover.as_deref(),
            (MARGIN, top, size),
            None,
            fallback,
            &mut dropped,
        ));
        let tx = MARGIN + size + 40;
        s.push_str(&format!(
            r##"<rect x="{MARGIN}" y="{top}" width="{size}" height="{size}" fill="none" stroke="{INK}" stroke-width="{LINE}"/>
<text x="{tx}" y="{}" font-family="Dela Gothic One" font-size="50" fill="{INK}">{}</text>
<text x="{tx}" y="{}" font-family="Dela Gothic One" font-size="50" fill="{INK}">{}</text>
<text x="{tx}" y="{}" font-size="34" font-weight="600" fill="{INK}">{}</text>
<text x="{tx}" y="{}" font-family="Dela Gothic One" font-size="40" fill="{PURPLE}">×{} <tspan font-family="Manrope" font-size="26" font-weight="700">{}</tspan></text>
"##,
            top + 70, slot(&line(&album.title, 0), 18),
            top + 130, slot(&line(&album.title, 1), 18),
            top + 200, slot(&album.artist, 30),
            top + 290, album.plays, slot(&c.plays_label, 20),
        ));
        y = top + size + 40;
    }

    if !r.top_artists.is_empty() {
        s.push_str(&format!(
            r##"<text x="{MARGIN}" y="{}" font-family="Dela Gothic One" font-size="22" letter-spacing="2" fill="{VERMILION}">{}</text>
"##,
            y + 30,
            slot(&c.artists_label, 30),
        ));
        let (step, radius) = (inner / 5, 86);
        let cy = y + 50 + radius;
        for (i, a) in r.top_artists.iter().take(5).enumerate() {
            let cx = MARGIN + step / 2 + i * step;
            let id = format!("photo{i}");
            let initial: String = a
                .name
                .chars()
                .next()
                .map(|ch| ch.to_uppercase().collect())
                .unwrap_or_default();
            let fallback = format!(
                r##"<circle cx="{cx}" cy="{cy}" r="{radius}" fill="{PURPLE}"/><text x="{cx}" y="{}" font-family="Dela Gothic One" font-size="76" text-anchor="middle" fill="{CREAM}">{}</text>"##,
                cy + 27,
                slot(&initial, 2),
            );
            s.push_str(&format!(
                r#"<clipPath id="{id}"><circle cx="{cx}" cy="{cy}" r="{radius}"/></clipPath>"#
            ));
            s.push_str(&framed_image(
                a.photo.as_deref(),
                (cx - radius, cy - radius, radius * 2),
                Some(&id),
                fallback,
                &mut dropped,
            ));
            s.push_str(&format!(
                r##"
<circle cx="{cx}" cy="{cy}" r="{radius}" fill="none" stroke="{INK}" stroke-width="{LINE}"/>
<circle cx="{}" cy="{}" r="24" fill="{GOLD}" stroke="{INK}" stroke-width="{LINE}"/><text x="{}" y="{}" font-family="Dela Gothic One" font-size="26" text-anchor="middle" fill="{INK}">{}</text>
<text x="{cx}" y="{}" font-size="26" font-weight="700" text-anchor="middle" fill="{INK}">{}</text>
<text x="{cx}" y="{}" font-family="Dela Gothic One" font-size="24" text-anchor="middle" fill="{PURPLE}">×{}</text>
"##,
                cx - 62, cy - 62,
                cx - 62, cy - 53, i + 1,
                cy + radius + 40, slot(&a.name, 13),
                cy + radius + 74, a.plays,
            ));
        }
    }

    let foot_y = 1404;
    s.push_str(&format!(
        r##"<circle cx="{}" cy="{}" r="9" fill="{GOLD}" stroke="{INK}" stroke-width="{LINE}"/><text x="{}" y="{}" font-family="Dela Gothic One" font-size="28" text-anchor="middle" fill="{PURPLE}">lucky.lucassantana.tech</text><circle cx="{}" cy="{}" r="9" fill="{GOLD}" stroke="{INK}" stroke-width="{LINE}"/>
</svg>"##,
        w / 2 - 270, foot_y,
        w / 2, foot_y + 10,
        w / 2 + 270, foot_y,
    ));
    (s, dropped)
}

/// Most tracks the playlist card lists.
pub const PLAYLIST_TRACKS: usize = 10;

/// The server playlist's cover: a framed 2x2 mosaic of the first four
/// covers beside the server's name and numbers, then the numbered
/// tracklist with how many times each song was asked for and its 👍.
fn build_playlist_svg(r: &RecapPayload, c: &PlaylistCard) -> (String, usize) {
    let mut dropped = 0;
    let w = WIDTH as usize;
    let right = w - MARGIN;
    let mut s = header_svg(r, "SERVER PLAYLIST");

    // Mosaic: an album cover made of the first four covers.
    let (mx, my, ms) = (MARGIN, 240, 460);
    let half = ms / 2;
    for (i, fill) in [PURPLE, GOLD, VERMILION, INK].iter().enumerate() {
        let (x, y) = (mx + (i % 2) * half, my + (i / 2) * half);
        let fallback = format!(
            r##"<rect x="{x}" y="{y}" width="{half}" height="{half}" fill="{fill}"/><circle class="sun" cx="{}" cy="{}" r="{}" fill="{CREAM}"/>"##,
            x + half / 2,
            y + half / 2,
            half / 6
        );
        let cover = r.top_tracks.get(i).and_then(|t| t.cover.as_deref());
        s.push_str(&framed_image(
            cover,
            (x, y, half),
            None,
            fallback,
            &mut dropped,
        ));
    }
    s.push_str(&format!(
        r##"
<rect x="{mx}" y="{}" width="{ms}" height="{LINE}" fill="{INK}"/><rect x="{}" y="{my}" width="{LINE}" height="{ms}" fill="{INK}"/>
<rect x="{mx}" y="{my}" width="{ms}" height="{ms}" fill="none" stroke="{INK}" stroke-width="{LINE}"/>
<circle cx="{}" cy="{}" r="46" fill="{GOLD}" stroke="{INK}" stroke-width="{LINE}"/><path d="M{} {} l34 20 l-34 20 z" fill="{INK}"/>
"##,
        my + half - LINE / 2,
        mx + half - LINE / 2,
        mx + ms - 30, my + ms - 30,
        mx + ms - 42, my + ms - 50,
    ));

    // Name and numbers beside the mosaic.
    let tx = mx + ms + 40;
    s.push_str(&format!(
        r##"<text x="{tx}" y="{}" font-family="Dela Gothic One" font-size="22" letter-spacing="2" fill="{VERMILION}">{}</text>
<text x="{tx}" y="{}" font-family="Dela Gothic One" font-size="46" fill="{INK}">{}</text>
<text x="{tx}" y="{}" font-family="Dela Gothic One" font-size="46" fill="{INK}">{}</text>
"##,
        my + 26, slot(&c.kicker, 30),
        my + 92, slot(&line(&c.name, 0), 18),
        my + 150, slot(&line(&c.name, 1), 18),
    ));
    // A one-line name pulls the numbers up under it.
    let name_lines = if line(&c.name, 1).is_empty() { 1 } else { 2 };
    for (i, stat) in c.stats.iter().take(3).enumerate() {
        let y = my + 122 + name_lines * 58 + i * 92;
        s.push_str(&format!(
            r##"<text x="{tx}" y="{y}" font-family="Dela Gothic One" font-size="52" fill="{PURPLE}">{}</text><text x="{tx}" y="{}" font-size="20" font-weight="700" letter-spacing="1" fill="{INK}">{}</text>
"##,
            slot(&stat.value, 10),
            y + 30,
            slot(&stat.label, 34),
        ));
    }

    // Tracklist.
    let ly = my + ms + 64;
    s.push_str(&format!(
        r##"<text x="{MARGIN}" y="{ly}" font-family="Dela Gothic One" font-size="22" letter-spacing="2" fill="{VERMILION}">{}</text><rect x="{MARGIN}" y="{}" width="{}" height="{LINE}" fill="{INK}"/>
"##,
        slot(&c.tracks_label, 30),
        ly + 16,
        w - 2 * MARGIN,
    ));
    let row = 54;
    for (i, t) in r.top_tracks.iter().take(PLAYLIST_TRACKS).enumerate() {
        let top = ly + 24 + i * row;
        let base = top + row / 2 + 10;
        if i % 2 == 1 {
            s.push_str(&format!(
                r##"<rect x="{MARGIN}" y="{top}" width="{}" height="{row}" fill="{GOLD}" fill-opacity="0.18"/>"##,
                w - 2 * MARGIN
            ));
        }
        s.push_str(&format!(
            r##"
<text x="{}" y="{base}" font-family="Dela Gothic One" font-size="30" text-anchor="end" fill="{PURPLE}">{}</text>
<text x="{}" y="{base}" font-size="28" font-weight="700" fill="{INK}">{}<tspan dx="14" font-size="24" font-weight="600" fill="{PURPLE}">{}</tspan></text>
"##,
            MARGIN + 52, i + 1,
            MARGIN + 72, slot(&t.title, 34), slot(&t.author, 20),
        ));
        // Two right-hand columns: times asked for, then 👍.
        if t.plays > 0 {
            s.push_str(&format!(
                r##"<text x="{}" y="{base}" font-family="Dela Gothic One" font-size="24" text-anchor="end" fill="{INK}">×{}</text>"##,
                right - 110,
                t.plays
            ));
        }
        if t.likes > 0 {
            s.push_str(&format!(
                r##"<text x="{}" y="{base}" font-size="26" font-weight="800" text-anchor="end" fill="{VERMILION}">{}<tspan dx="8" font-family="Noto Emoji" font-size="22">👍</tspan></text>"##,
                right - 12,
                t.likes
            ));
        }
    }

    let foot_y = 1404;
    s.push_str(&format!(
        r##"<circle cx="{}" cy="{}" r="9" fill="{GOLD}" stroke="{INK}" stroke-width="{LINE}"/><text x="{}" y="{}" font-family="Dela Gothic One" font-size="28" text-anchor="middle" fill="{PURPLE}">lucky.lucassantana.tech</text><circle cx="{}" cy="{}" r="9" fill="{GOLD}" stroke="{INK}" stroke-width="{LINE}"/>
</svg>"##,
        w / 2 - 270, foot_y,
        w / 2, foot_y + 10,
        w / 2 + 270, foot_y,
    ));
    (s, dropped)
}

/// Line `n` (0 or 1) of a title wrapped at a word boundary near 18 columns;
/// what does not fit on two lines is cut by the slot.
fn line(title: &str, n: usize) -> String {
    let words: Vec<&str> = title.split_whitespace().collect();
    let mut first = String::new();
    let mut i = 0;
    while i < words.len() {
        let next = if first.is_empty() {
            words[i].to_string()
        } else {
            format!("{first} {}", words[i])
        };
        if next.width() > 18 && !first.is_empty() {
            break;
        }
        first = next;
        i += 1;
    }
    if n == 0 { first } else { words[i..].join(" ") }
}

fn date(iso: &str) -> &str {
    iso.get(..10).unwrap_or(iso)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_before_escaping_and_never_splits_an_entity() {
        let raw = format!("{}&", "a".repeat(9));
        // Truncating the escaped "&amp;" at width 10 would split it.
        assert_eq!(slot(&raw, 10), "\u{2068}aaaaaaaaa&amp;\u{2069}");
        assert_eq!(
            slot(&format!("{}&b", "a".repeat(9)), 10),
            "\u{2068}aaaaaaaaa…\u{2069}"
        );
    }

    #[test]
    fn drops_controls_and_bidi_overrides_and_flattens_newlines() {
        assert_eq!(sanitize("a\u{0}b\u{202e}c\nd\u{2066}e"), "abc de");
    }

    #[test]
    fn cjk_counts_double_width() {
        assert_eq!(truncate("日本語の曲名", 7), "日本語…");
    }

    #[test]
    fn font_db_requires_every_brand_and_fallback_family() {
        let fonts = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("fonts");
        let dir = std::env::temp_dir().join("lucky-render-one-font");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::copy(fonts.join("Manrope.ttf"), dir.join("Manrope.ttf")).unwrap();
        let err = font_db(&dir).unwrap_err();
        assert!(
            err.contains("Dela Gothic One") && err.contains("Noto Emoji"),
            "{err}"
        );
        assert!(font_db(&fonts).is_ok());
    }

    #[test]
    fn strips_arabic_letter_mark_and_combining_grapheme_joiner() {
        assert_eq!(sanitize("a\u{61c}b\u{34f}c"), "abc");
    }

    #[test]
    fn autoplay_percent_does_not_overflow() {
        assert_eq!(autoplay_percent(u32::MAX, u32::MAX), 100);
        assert_eq!(autoplay_percent(52, 87), 60);
        assert_eq!(autoplay_percent(5, 0), 0);
    }

    #[test]
    fn every_family_in_the_fallback_chain_is_required() {
        for family in FALLBACK.split(", ") {
            assert!(REQUIRED_FAMILIES.contains(&family), "{family}");
        }
    }

    #[test]
    fn strips_zero_width_format_chars_but_keeps_zwj() {
        assert_eq!(
            sanitize("a\u{200b}b\u{200c}c\u{200e}d\u{200f}e\u{2060}f\u{2064}g\u{feff}h"),
            "abcdefgh"
        );
        assert_eq!(sanitize("👩\u{200d}💻"), "👩\u{200d}💻");
    }

    #[test]
    fn sanitize_caps_raw_input_before_normalizing() {
        let long = format!("a{}", "\u{200b}".repeat(200_000));
        assert_eq!(sanitize(&long), "a");
        let marks = format!("a{}", "\u{301}".repeat(200_000));
        assert!(sanitize(&marks).chars().count() <= 512);
    }

    #[test]
    fn truncate_bounds_by_grapheme_count_even_when_width_is_zero() {
        // U+200D joined with nothing has width 0 and does not split graphemes.
        let text = "a\u{200d}".repeat(100);
        assert!(truncate(&text, 10).graphemes(true).count() <= 10);
        let long = "a".repeat(100);
        assert_eq!(truncate(&long, 10).chars().count(), 10);
    }

    fn payload_with_covers(covers: Vec<Option<String>>) -> RecapPayload {
        RecapPayload {
            schema_version: 1,
            guild_id: "g".into(),
            from: "2026-10-04T00:00:00Z".into(),
            to: "2026-10-11T00:00:00Z".into(),
            plays: 3,
            skips: 0,
            autoplay_plays: 0,
            listened_seconds: 60,
            heading: None,
            hero: None,
            sound: None,
            playlist: None,
            top_artists: vec![],
            top_tracks: covers
                .into_iter()
                .map(|cover| TopTrack {
                    title: "t".into(),
                    author: "a".into(),
                    plays: 1,
                    cover,
                    likes: 0,
                })
                .collect(),
        }
    }

    fn png_cover() -> String {
        use base64::Engine;
        let mut out = Vec::new();
        let mut enc = png::Encoder::new(&mut out, 4, 4);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        let mut w = enc.write_header().unwrap();
        w.write_image_data(&[90; 48]).unwrap();
        w.finish().unwrap();
        base64::engine::general_purpose::STANDARD.encode(out)
    }

    #[test]
    fn invalid_cover_falls_back_to_placeholder_and_is_counted() {
        let r = payload_with_covers(vec![Some(png_cover()), Some("bad!".into()), None, None]);
        let (svg, dropped) = build_svg_counted(&r);
        assert_eq!(dropped, 1);
        assert!(svg.contains("data:image/png;base64,"));
        // The brand icon plus the one valid cover.
        assert_eq!(svg.matches("<image ").count(), 2);
        assert_eq!(svg.matches("class=\"sun\"").count(), 3);
    }

    #[test]
    fn only_the_tiles_drawn_are_inspected() {
        // 26 tracks fill a 5x5 grid; the 26th cover is never touched.
        let mut covers = vec![None; 25];
        covers.push(Some("bad!".into()));
        assert_eq!(build_svg_counted(&payload_with_covers(covers)).1, 0);
    }

    #[test]
    fn font_db_fails_on_an_empty_dir() {
        let dir = std::env::temp_dir().join("lucky-render-no-fonts");
        std::fs::create_dir_all(&dir).unwrap();
        assert!(font_db(&dir).is_err());
    }

    #[test]
    fn rejects_unknown_fields() {
        let json = r#"{"schemaVersion":1,"guildId":"g","from":"","to":"","plays":0,"skips":0,"autoplayPlays":0,"listenedSeconds":0,"topTracks":[],"topArtists":[],"playedBy":"u"}"#;
        assert!(serde_json::from_str::<RecapPayload>(json).is_err());
    }
}
