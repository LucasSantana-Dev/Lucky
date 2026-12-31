# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.124.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.124.1...v2.124.2) (2026-12-31)


### Bug Fixes

* **bot:** count only sessions with listeners in the Discord status ([#3999](https://github.com/LucasSantana-Dev/Lucky/issues/3999)) ([341ccb5](https://github.com/LucasSantana-Dev/Lucky/commit/341ccb56377ee701a4aae7167d25d825933fce93))
* **ci:** verify the manifest tag before release PR discovery ([#3998](https://github.com/LucasSantana-Dev/Lucky/issues/3998)) ([bd13e9b](https://github.com/LucasSantana-Dev/Lucky/commit/bd13e9b9610921f8d70739378d54b75e843ca4f9))

## [2.124.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.124.0...v2.124.1) (2026-12-28)


### Bug Fixes

* **bot:** reject conflicting artist credits in Spotify playback ([#3995](https://github.com/LucasSantana-Dev/Lucky/issues/3995)) ([0677ce2](https://github.com/LucasSantana-Dev/Lucky/commit/0677ce2a6d053e4bd6bf5d7bed52ceedfa634b31))

## [2.124.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.123.1...v2.124.0) (2026-12-27)


### Features

* **bot:** count Guild membership and PlayRequest write outcomes ([#3993](https://github.com/LucasSantana-Dev/Lucky/issues/3993)) ([9c1bf62](https://github.com/LucasSantana-Dev/Lucky/commit/9c1bf62e6008b926cd72881edf9c3751407ff6ff))


### Bug Fixes

* **bot:** report caught play mode failures in the command outcome ([#3991](https://github.com/LucasSantana-Dev/Lucky/issues/3991)) ([a375b3a](https://github.com/LucasSantana-Dev/Lucky/commit/a375b3a75dc45689547a6738ca84a7b735b70bb1))
* **frontend:** keep the first play path clear after adding Lucky ([#3992](https://github.com/LucasSantana-Dev/Lucky/issues/3992)) ([97c0fb9](https://github.com/LucasSantana-Dev/Lucky/commit/97c0fb92e19c97889c9eed137de9469933c54cec))

## [2.123.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.123.0...v2.123.1) (2026-12-27)


### Bug Fixes

* **backend:** skip early Discord Guild retries beyond the wait budget ([#3986](https://github.com/LucasSantana-Dev/Lucky/issues/3986)) ([9152e73](https://github.com/LucasSantana-Dev/Lucky/commit/9152e73ee44d6e3794f05086682a52c9801e9510))
* **bot:** skip identical soundcloud searches after a typed miss ([#3988](https://github.com/LucasSantana-Dev/Lucky/issues/3988)) ([f75bec9](https://github.com/LucasSantana-Dev/Lucky/commit/f75bec918316df9133d1cfd59ea407fba79308f3))


### Performance Improvements

* **bot:** suspend next track timers during empty 24/7 holds ([#3987](https://github.com/LucasSantana-Dev/Lucky/issues/3987)) ([3cb7cd8](https://github.com/LucasSantana-Dev/Lucky/commit/3cb7cd85fa3a565c24b589f59cde4c5d3c23a437))

## [2.123.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.122.1...v2.123.0) (2026-12-26)


### Features

* **backend:** define the v2 human Guild cohort contract ([#3974](https://github.com/LucasSantana-Dev/Lucky/issues/3974)) ([af014cb](https://github.com/LucasSantana-Dev/Lucky/commit/af014cb40a6b557c889f95858bda930e6a32a5e0))
* **backend:** distinguish registered invites from validated OAuth claims ([#3981](https://github.com/LucasSantana-Dev/Lucky/issues/3981)) ([af8e8c2](https://github.com/LucasSantana-Dev/Lucky/commit/af8e8c25fc72ec4e8ae36b07ce678bc9aa2025e4))
* **backend:** read first Guild episodes with verified request coverage ([#3983](https://github.com/LucasSantana-Dev/Lucky/issues/3983)) ([86d8eee](https://github.com/LucasSantana-Dev/Lucky/commit/86d8eeeb31adf36d05c7128d01a67640870b512f))
* **bot:** link explicit music requests to the first Track start ([#3977](https://github.com/LucasSantana-Dev/Lucky/issues/3977)) ([9ca2dcf](https://github.com/LucasSantana-Dev/Lucky/commit/9ca2dcf14aeb3d28849667cb88070627e00db85f))
* **bot:** time play search, queue insertion and recovery waits ([#3982](https://github.com/LucasSantana-Dev/Lucky/issues/3982)) ([819d358](https://github.com/LucasSantana-Dev/Lucky/commit/819d358d3aed76b5f5954a3d6a65e89200b689cb))
* **support:** triage inbox reports with developer-only status updates ([#3976](https://github.com/LucasSantana-Dev/Lucky/issues/3976)) ([ac4f8fa](https://github.com/LucasSantana-Dev/Lucky/commit/ac4f8fa46ba24f0dc0c4b9d416a729b2dbaeac7f))


### Bug Fixes

* **backend:** bind invite attempts to fresh matching OAuth authorizations ([#3975](https://github.com/LucasSantana-Dev/Lucky/issues/3975)) ([fa6532a](https://github.com/LucasSantana-Dev/Lucky/commit/fa6532ab83ef6e82563e2209e40046ddb1bde904))
* **backend:** require a complete first-install population for human cohorts ([#3985](https://github.com/LucasSantana-Dev/Lucky/issues/3985)) ([533ff15](https://github.com/LucasSantana-Dev/Lucky/commit/533ff15f29cc73d3e988ee73de89cfb902fe1472))
* **bot:** credit provider health only when a replacement starts ([#3984](https://github.com/LucasSantana-Dev/Lucky/issues/3984)) ([f6f6894](https://github.com/LucasSantana-Dev/Lucky/commit/f6f68946b4759c9d507b20abab9e3ac36c3cf2c7))
* **bot:** refresh nowplaying track and progress after locale lookup ([#3979](https://github.com/LucasSantana-Dev/Lucky/issues/3979)) ([795684b](https://github.com/LucasSantana-Dev/Lucky/commit/795684b6d5c233bf4aa5befe696342251cb5b42f))
* **bot:** report failed initial command replies in the existing outcome ([#3973](https://github.com/LucasSantana-Dev/Lucky/issues/3973)) ([326737b](https://github.com/LucasSantana-Dev/Lucky/commit/326737bf293563d4f78b7d0c8bb46c5158203717))

## [2.122.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.122.0...v2.122.1) (2026-12-26)


### Bug Fixes

* **admin:** distinguish recorded activity from adoption ([#3967](https://github.com/LucasSantana-Dev/Lucky/issues/3967)) ([a0e810e](https://github.com/LucasSantana-Dev/Lucky/commit/a0e810ef4379e476f9f4cd59284c73dad3d87bea))
* **admin:** scope Sentry and system status to available checks ([#3966](https://github.com/LucasSantana-Dev/Lucky/issues/3966)) ([f565786](https://github.com/LucasSantana-Dev/Lucky/commit/f565786ae1460b450eec91a692eaa372b5f8a021))
* **admin:** separate acquisition counts without inferring conversion ([#3965](https://github.com/LucasSantana-Dev/Lucky/issues/3965)) ([852b30b](https://github.com/LucasSantana-Dev/Lucky/commit/852b30b18e73ffe8c6499d7db4f74befe9f26f45))
* **grafana:** distinguish missing service logs from zero warnings ([#3972](https://github.com/LucasSantana-Dev/Lucky/issues/3972)) ([3d89e74](https://github.com/LucasSantana-Dev/Lucky/commit/3d89e744ad0c1af123681f1800c887258687adc1))
* **grafana:** separate invite clicks from membership events ([#3970](https://github.com/LucasSantana-Dev/Lucky/issues/3970)) ([932cd5e](https://github.com/LucasSantana-Dev/Lucky/commit/932cd5e7a5d4f920e62aae5ab11fb3134d116780))
* **support:** clean control characters instead of rejecting reports ([#3969](https://github.com/LucasSantana-Dev/Lucky/issues/3969)) ([3410d55](https://github.com/LucasSantana-Dev/Lucky/commit/3410d55fbb5ec1ce2dde7421a3d1d4cc91d3eea4))

## [2.122.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.121.1...v2.122.0) (2026-12-26)


### Features

* **grafana:** compare recorded commands with bot counters and drops ([#3963](https://github.com/LucasSantana-Dev/Lucky/issues/3963)) ([b24227a](https://github.com/LucasSantana-Dev/Lucky/commit/b24227a3a30c81bc905fe488a94ad268d183b126))
* **grafana:** separate Guild requests from broad activity ([#3962](https://github.com/LucasSantana-Dev/Lucky/issues/3962)) ([f9dc2f7](https://github.com/LucasSantana-Dev/Lucky/commit/f9dc2f73fed9f8ab06a91d9c2419a1cf552337ed))


### Bug Fixes

* **admin:** distinguish empty samples from measured zero ([#3961](https://github.com/LucasSantana-Dev/Lucky/issues/3961)) ([48518e9](https://github.com/LucasSantana-Dev/Lucky/commit/48518e99c20d0a8124d25b75cf78d5ecd64ec707))

## [2.121.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.121.0...v2.121.1) (2026-12-26)


### Bug Fixes

* **graphql:** reject invalid GET JSON and extreme nesting ([#3958](https://github.com/LucasSantana-Dev/Lucky/issues/3958)) ([c663eed](https://github.com/LucasSantana-Dev/Lucky/commit/c663eed9f60e608e312746615576f9aea3557513))
* **offers:** check recap channel permissions before claiming ([#3954](https://github.com/LucasSantana-Dev/Lucky/issues/3954)) ([6b8b5a3](https://github.com/LucasSantana-Dev/Lucky/commit/6b8b5a3fe73193ef30f8d0bf3137d66b0ca58d0a))
* **play:** explain unavailable audio files and sanitize titles ([#3957](https://github.com/LucasSantana-Dev/Lucky/issues/3957)) ([6707c7e](https://github.com/LucasSantana-Dev/Lucky/commit/6707c7e141f72940a61c34acd9841293da300d43))
* **queue:** keep tracks on inconclusive rescue probes ([#3953](https://github.com/LucasSantana-Dev/Lucky/issues/3953)) ([744e051](https://github.com/LucasSantana-Dev/Lucky/commit/744e051d684ec7778393dcecfcd3daeaef9dc815))
* **support:** normalize multipart report line breaks ([#3955](https://github.com/LucasSantana-Dev/Lucky/issues/3955)) ([1db100b](https://github.com/LucasSantana-Dev/Lucky/commit/1db100b368bf9c3bd73898d850c045e5a7297839))

## [2.121.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.120.0...v2.121.0) (2026-12-26)


### Features

* **bot:** add dj, artist and genre modes to /play ([#3943](https://github.com/LucasSantana-Dev/Lucky/issues/3943)) ([fb9e906](https://github.com/LucasSantana-Dev/Lucky/commit/fb9e9064c95530ab2d634383fe390990bb94c86f))
* **bot:** invite feedback in one weekly recap ([#3945](https://github.com/LucasSantana-Dev/Lucky/issues/3945)) ([90c9404](https://github.com/LucasSantana-Dev/Lucky/commit/90c940460fd2f33b47a7d65e03b87924c2ffb6c4))

## [2.120.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.119.6...v2.120.0) (2026-12-24)


### Features

* **bot:** offer a christmas mix when someone joins voice ([#3939](https://github.com/LucasSantana-Dev/Lucky/issues/3939)) ([51cbc8e](https://github.com/LucasSantana-Dev/Lucky/commit/51cbc8ed51992d78bdf98d3b0f05da9d16c84e9d))

## [2.119.6](https://github.com/LucasSantana-Dev/Lucky/compare/v2.119.5...v2.119.6) (2026-12-24)


### Bug Fixes

* **deploy:** tighten the limits on the deploy hook ([#3938](https://github.com/LucasSantana-Dev/Lucky/issues/3938)) ([061662e](https://github.com/LucasSantana-Dev/Lucky/commit/061662e24211139501fe6769670afd38a534c86c))

## [2.119.5](https://github.com/LucasSantana-Dev/Lucky/compare/v2.119.4...v2.119.5) (2026-12-24)


### Bug Fixes

* **backend:** pause member lookups after a discord 429 ([#3928](https://github.com/LucasSantana-Dev/Lucky/issues/3928)) ([f324daf](https://github.com/LucasSantana-Dev/Lucky/commit/f324daf0a4bc318a311ec22ff2425dc9ee77a7e8))
* **backend:** retry transient member lookups and evict oldest cache ([#3802](https://github.com/LucasSantana-Dev/Lucky/issues/3802)) ([eeab78b](https://github.com/LucasSantana-Dev/Lucky/commit/eeab78bc708dfe953fd1f5a3ef3159be656a6bf4)), closes [#3756](https://github.com/LucasSantana-Dev/Lucky/issues/3756)
* **backend:** tighten input limits on support and csp report routes ([#3933](https://github.com/LucasSantana-Dev/Lucky/issues/3933)) ([9717570](https://github.com/LucasSantana-Dev/Lucky/commit/9717570d7d18e34e84e9d7c2e5b090591da0d1b8))
* **backend:** tighten the limits on graphql requests ([#3934](https://github.com/LucasSantana-Dev/Lucky/issues/3934)) ([3f503c2](https://github.com/LucasSantana-Dev/Lucky/commit/3f503c2983b0221b0cf287471a8a46e88a77629b))
* **play:** open direct audio links with YouTube on ([#3923](https://github.com/LucasSantana-Dev/Lucky/issues/3923)) ([a2b7a3f](https://github.com/LucasSantana-Dev/Lucky/commit/a2b7a3f6ba31187d596557b7a32792d611ad14b0))
* **play:** open direct links only on known file hosts ([#3926](https://github.com/LucasSantana-Dev/Lucky/issues/3926)) ([b14abfc](https://github.com/LucasSantana-Dev/Lucky/commit/b14abfc10e9b4fee9e30d6b743ea998287dcb0f9))
* **play:** open SoundCloud, Apple Music and Vimeo links with YouTube on ([#3925](https://github.com/LucasSantana-Dev/Lucky/issues/3925)) ([8fa16f3](https://github.com/LucasSantana-Dev/Lucky/commit/8fa16f39af91442865b74b1b6ac8dab3190be566))
* **play:** read Apple Music links and play the right recording ([#3927](https://github.com/LucasSantana-Dev/Lucky/issues/3927)) ([588520c](https://github.com/LucasSantana-Dev/Lucky/commit/588520cec8562497fd4526685d0b3b4d8467d197))

## [2.119.4](https://github.com/LucasSantana-Dev/Lucky/compare/v2.119.3...v2.119.4) (2026-12-23)


### Bug Fixes

* **backend:** answer 4xx when a request body cannot be parsed ([#3919](https://github.com/LucasSantana-Dev/Lucky/issues/3919)) ([5c731c4](https://github.com/LucasSantana-Dev/Lucky/commit/5c731c409d447039501f5f81c29713edc8e3b83f))
* **bot:** open direct audio links only on public hosts ([#3921](https://github.com/LucasSantana-Dev/Lucky/issues/3921)) ([3f01e47](https://github.com/LucasSantana-Dev/Lucky/commit/3f01e472821ead5bc0ff7775fad1b0f638f69479))
* **nginx:** pass the visitor address to the rate limiters ([#3920](https://github.com/LucasSantana-Dev/Lucky/issues/3920)) ([07791d5](https://github.com/LucasSantana-Dev/Lucky/commit/07791d55a3efe4a2ad0639dcc50948d91224314d))

## [2.119.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.119.2...v2.119.3) (2026-12-23)


### Bug Fixes

* **player:** say on the panel when nobody can hear the bot ([#3916](https://github.com/LucasSantana-Dev/Lucky/issues/3916)) ([39ed2dd](https://github.com/LucasSantana-Dev/Lucky/commit/39ed2dd12bb827b6424c9da21fee4b07ab6dc52b))

## [2.119.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.119.1...v2.119.2) (2026-12-23)


### Bug Fixes

* **autoplay:** keep autoplay within its share of Deezer's quota ([#3911](https://github.com/LucasSantana-Dev/Lucky/issues/3911)) ([f66012d](https://github.com/LucasSantana-Dev/Lucky/commit/f66012d138dc371d9c3746e57dee0533216f24a6))
* keep /forward, /rewind and /previous inside Discord's 3 s window ([#3915](https://github.com/LucasSantana-Dev/Lucky/issues/3915)) ([bcef9ee](https://github.com/LucasSantana-Dev/Lucky/commit/bcef9eeee06e21c614e8b54200ff5202e25c7600))


### Performance Improvements

* **music:** skip the song at once instead of after Discord's answer ([#3913](https://github.com/LucasSantana-Dev/Lucky/issues/3913)) ([e95ca31](https://github.com/LucasSantana-Dev/Lucky/commit/e95ca311f09c355d59b4d248d69d05e867055311))
* **player:** make the skip, pause and stop buttons act at once ([#3914](https://github.com/LucasSantana-Dev/Lucky/issues/3914)) ([aa68473](https://github.com/LucasSantana-Dev/Lucky/commit/aa68473f52db0d9709b2dc6f83c4ef8da809235a))

## [2.119.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.119.0...v2.119.1) (2026-12-23)


### Bug Fixes

* **player:** wait at least 15 s to join a voice channel ([#3907](https://github.com/LucasSantana-Dev/Lucky/issues/3907)) ([0da1cbf](https://github.com/LucasSantana-Dev/Lucky/commit/0da1cbf74ed90c36c1a47e2a7121f1fc71030229))
* **play:** open YouTube Music album links ([#3909](https://github.com/LucasSantana-Dev/Lucky/issues/3909)) ([a56aaf2](https://github.com/LucasSantana-Dev/Lucky/commit/a56aaf216046c89a661122f811375a6e33993f3e))
* **play:** play pasted links that carry extra parameters ([#3910](https://github.com/LucasSantana-Dev/Lucky/issues/3910)) ([3eda292](https://github.com/LucasSantana-Dev/Lucky/commit/3eda2925f88baa383c21a4b07b7892caaff5dbb0))

## [2.119.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.118.4...v2.119.0) (2026-12-23)


### Features

* **player:** log when a song's download fails midway ([#3903](https://github.com/LucasSantana-Dev/Lucky/issues/3903)) ([72c73fe](https://github.com/LucasSantana-Dev/Lucky/commit/72c73feff36863429cc99636e1aa518e3361700a))


### Bug Fixes

* **play:** find remastered songs named with the year first ([#3906](https://github.com/LucasSantana-Dev/Lucky/issues/3906)) ([cc97915](https://github.com/LucasSantana-Dev/Lucky/commit/cc97915ede8a7cfaa9b5a2b7439b461a4908a6f7))
* **play:** find songs when words are typed joined or split ([#3904](https://github.com/LucasSantana-Dev/Lucky/issues/3904)) ([3d9c90c](https://github.com/LucasSantana-Dev/Lucky/commit/3d9c90ce5e847397527ece8b8c81edf1e2cf75a4))

## [2.118.4](https://github.com/LucasSantana-Dev/Lucky/compare/v2.118.3...v2.118.4) (2026-12-23)


### Bug Fixes

* **player:** get out of a YouTube search block as a new visitor ([#3901](https://github.com/LucasSantana-Dev/Lucky/issues/3901)) ([670f742](https://github.com/LucasSantana-Dev/Lucky/commit/670f7421ea819df9ba477fe74ed51a975b9d6f58))


### Performance Improvements

* **autoplay:** ask YouTube for fewer searches ([#3902](https://github.com/LucasSantana-Dev/Lucky/issues/3902)) ([ceba8df](https://github.com/LucasSantana-Dev/Lucky/commit/ceba8dfdf82d80f8b539da87520e0c4643b0ef12))
* **music:** skip the YouTube page when the player API is enough ([#3899](https://github.com/LucasSantana-Dev/Lucky/issues/3899)) ([3b12394](https://github.com/LucasSantana-Dev/Lucky/commit/3b123947ae9a0e2099412f66382752f54bef568c))

## [2.118.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.118.2...v2.118.3) (2026-12-23)


### Performance Improvements

* **music:** stop at the first YouTube client that gives audio ([#3897](https://github.com/LucasSantana-Dev/Lucky/issues/3897)) ([d3e0f90](https://github.com/LucasSantana-Dev/Lucky/commit/d3e0f90f3d259af977c8e13bcdc2e5dbe7b7fc02))

## [2.118.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.118.1...v2.118.2) (2026-12-23)


### Bug Fixes

* **frontend:** translate the remaining English text on the site ([#3894](https://github.com/LucasSantana-Dev/Lucky/issues/3894)) ([090b3e8](https://github.com/LucasSantana-Dev/Lucky/commit/090b3e809deb7e7c73f2b2d57cd22b67e8437acf))


### Performance Improvements

* **music:** keep YouTube's processed player script between songs ([#3892](https://github.com/LucasSantana-Dev/Lucky/issues/3892)) ([e982c4c](https://github.com/LucasSantana-Dev/Lucky/commit/e982c4c039e77db3eb5b866b5d576c716ec1926e))
* **music:** skip stream manifests when YouTube offers direct audio ([#3895](https://github.com/LucasSantana-Dev/Lucky/issues/3895)) ([3f63012](https://github.com/LucasSantana-Dev/Lucky/commit/3f63012c05d2ad421db90e4aeab5460e02a1f1a6))

## [2.118.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.118.0...v2.118.1) (2026-12-23)


### Bug Fixes

* **frontend:** make the site readable on phones and for screen readers ([#3889](https://github.com/LucasSantana-Dev/Lucky/issues/3889)) ([cd0a7e8](https://github.com/LucasSantana-Dev/Lucky/commit/cd0a7e83f14ca6971e424d94a70d62d6415b0a18))
* **music:** bring a session left alone to the member who asks for a song ([#3885](https://github.com/LucasSantana-Dev/Lucky/issues/3885)) ([ce09468](https://github.com/LucasSantana-Dev/Lucky/commit/ce09468b2976ac09b8be311238dde38fd8aacb66))
* **music:** play a link pasted inside brackets or a sentence ([#3887](https://github.com/LucasSantana-Dev/Lucky/issues/3887)) ([71a45b4](https://github.com/LucasSantana-Dev/Lucky/commit/71a45b4a0806f9dc2ef05006179368250cd3c680))


### Performance Improvements

* **backend:** stop the web player from waiting for Discord on each click ([#3888](https://github.com/LucasSantana-Dev/Lucky/issues/3888)) ([e59d309](https://github.com/LucasSantana-Dev/Lucky/commit/e59d3091cd34f7dacb0e14e1030741a81f21e021))
* **music:** log how long each yt-dlp step takes before a song starts ([#3890](https://github.com/LucasSantana-Dev/Lucky/issues/3890)) ([4dd2ed4](https://github.com/LucasSantana-Dev/Lucky/commit/4dd2ed474af604c722a52a8104961f03feb46100))

## [2.118.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.117.0...v2.118.0) (2026-12-23)


### Features

* **bot:** add a Play now button to queued /play replies ([#3877](https://github.com/LucasSantana-Dev/Lucky/issues/3877)) ([94c7514](https://github.com/LucasSantana-Dev/Lucky/commit/94c75149add073737930e0cd1799f4263ce4fd33))
* **bot:** turn autoplay on and off with a command ([#3875](https://github.com/LucasSantana-Dev/Lucky/issues/3875)) ([a6fdb03](https://github.com/LucasSantana-Dev/Lucky/commit/a6fdb03873142adf3313e0ff645a952cfa1d07a5))
* **site:** give the landing page a Portuguese and a Spanish address ([#3874](https://github.com/LucasSantana-Dev/Lucky/issues/3874)) ([98efad4](https://github.com/LucasSantana-Dev/Lucky/commit/98efad48264291f6a19b7a59b13a0adc67d9a6a3))


### Bug Fixes

* **autoplay:** learn from a stop early in an autoplay pick ([#3879](https://github.com/LucasSantana-Dev/Lucky/issues/3879)) ([0ade85b](https://github.com/LucasSantana-Dev/Lucky/commit/0ade85baf25bbc8b3d699e33875e568bbae9e511))
* **autoplay:** treat a Deezer artist without a radio as an empty answer ([#3856](https://github.com/LucasSantana-Dev/Lucky/issues/3856)) ([8d29717](https://github.com/LucasSantana-Dev/Lucky/commit/8d2971732b1c755ba91f4d3e6e4a6756a23ed222))
* **bot:** check in the background whether YouTube search is back ([#3866](https://github.com/LucasSantana-Dev/Lucky/issues/3866)) ([417614f](https://github.com/LucasSantana-Dev/Lucky/commit/417614f9cb892d79f1f717756515675c063217ae))
* **bot:** count a removal survey Discord cannot deliver as undeliverable ([#3862](https://github.com/LucasSantana-Dev/Lucky/issues/3862)) ([e966f90](https://github.com/LucasSantana-Dev/Lucky/commit/e966f901cbdb6a5a53769d8b12c23b58be81c9ce))
* **bot:** fill in the length of songs from pasted YouTube links ([#3868](https://github.com/LucasSantana-Dev/Lucky/issues/3868)) ([5892bfc](https://github.com/LucasSantana-Dev/Lucky/commit/5892bfc3316e557597eff864b50d15ff1667661e))
* **bot:** keep the player controls when a 24/7 call empties ([#3852](https://github.com/LucasSantana-Dev/Lucky/issues/3852)) ([da4835c](https://github.com/LucasSantana-Dev/Lucky/commit/da4835c394b4365684c08f1b60a0d31b354717ca))
* **bot:** send the muted, stage and idle notices in the server's language ([#3864](https://github.com/LucasSantana-Dev/Lucky/issues/3864)) ([35b03e8](https://github.com/LucasSantana-Dev/Lucky/commit/35b03e80f622fe9fe0a2bb05475ade5d988fbccc))
* **bot:** start the welcome station when the person joins voice ([#3873](https://github.com/LucasSantana-Dev/Lucky/issues/3873)) ([2d09b59](https://github.com/LucasSantana-Dev/Lucky/commit/2d09b59ef7c0f254c41a3b1a05a8d717dd53f9d6))
* **bot:** stop reporting late /play suggestions as errors and drop "Prod by" from searches ([#3876](https://github.com/LucasSantana-Dev/Lucky/issues/3876)) ([90476fc](https://github.com/LucasSantana-Dev/Lucky/commit/90476fcb1789c46812756a85ef1f5f8a76502903))
* **deps:** bump the minor-patch group across 1 directory with 42 updates ([#3836](https://github.com/LucasSantana-Dev/Lucky/issues/3836)) ([ad928de](https://github.com/LucasSantana-Dev/Lucky/commit/ad928dea170931842d448f5fc10fce2833f8fd87))
* **feedback:** ask admins only what is missing ([#3880](https://github.com/LucasSantana-Dev/Lucky/issues/3880)) ([c852914](https://github.com/LucasSantana-Dev/Lucky/commit/c852914252d8899c70f44aa1bf217b5cc44cdb4f))
* **music:** clear the voice channel status before leaving ([#3881](https://github.com/LucasSantana-Dev/Lucky/issues/3881)) ([d9dcbb9](https://github.com/LucasSantana-Dev/Lucky/commit/d9dcbb9d289b3b1c979e9556eba76934acfc3fdb))
* **music:** open a normal session when /play now:true starts the call ([#3884](https://github.com/LucasSantana-Dev/Lucky/issues/3884)) ([5597480](https://github.com/LucasSantana-Dev/Lucky/commit/55974806d4b579427ea71fa20ec0e2b70c21d5b5))
* **music:** run the voice connect retry instead of cancelling it ([#3883](https://github.com/LucasSantana-Dev/Lucky/issues/3883)) ([5df3b8f](https://github.com/LucasSantana-Dev/Lucky/commit/5df3b8feb553cf203cbde198fe9433b8a8539ce1))
* **music:** say why the bot cannot join a full or closed voice channel ([#3882](https://github.com/LucasSantana-Dev/Lucky/issues/3882)) ([46ee914](https://github.com/LucasSantana-Dev/Lucky/commit/46ee9141acad736b3b532ff5bca1d0fdc98e6061))
* **onboarding:** start the station with the original song ([#3854](https://github.com/LucasSantana-Dev/Lucky/issues/3854)) ([ee29211](https://github.com/LucasSantana-Dev/Lucky/commit/ee292112f9cc65d68ffd375e33a0bb0d83d6a45b))
* **play:** announce the real queue position when autoplay is on ([#3863](https://github.com/LucasSantana-Dev/Lucky/issues/3863)) ([e7b6b5e](https://github.com/LucasSantana-Dev/Lucky/commit/e7b6b5e97acf544cbaeca1d54f2ba2d6f680de56))
* **player:** give each search its own track instead of a shared cached one ([#3867](https://github.com/LucasSantana-Dev/Lucky/issues/3867)) ([2d37616](https://github.com/LucasSantana-Dev/Lucky/commit/2d376168f061eff5325710c808de27282161fc6c))
* **player:** give YouTube playlist songs their duration and artist ([#3855](https://github.com/LucasSantana-Dev/Lucky/issues/3855)) ([9608439](https://github.com/LucasSantana-Dev/Lucky/commit/96084390306c37e212a4bb313bf532f43ac15628))
* **player:** go back to the default logged-in YouTube clients ([#3860](https://github.com/LucasSantana-Dev/Lucky/issues/3860)) ([469b4ca](https://github.com/LucasSantana-Dev/Lucky/commit/469b4caab458e6f5be9529e8cdce766d3119bcdc))
* **player:** keep the rest of a track paused in an empty call ([#3851](https://github.com/LucasSantana-Dev/Lucky/issues/3851)) ([1e39220](https://github.com/LucasSantana-Dev/Lucky/commit/1e392202873bd283cccddab1d8c606fafc996c51))
* **play:** explain why a song or Spotify link was not found ([#3853](https://github.com/LucasSantana-Dev/Lucky/issues/3853)) ([6d76fe2](https://github.com/LucasSantana-Dev/Lucky/commit/6d76fe2f327752c0f9d024775a4bc0529b5268c6))
* **site:** tell people Lucky joined their server and what to do next ([#3872](https://github.com/LucasSantana-Dev/Lucky/issues/3872)) ([a58e9bc](https://github.com/LucasSantana-Dev/Lucky/commit/a58e9bc2e260343942110337618d129823ff5d2a))


### Performance Improvements

* **backend:** load the dashboard server list without per-server Discord calls ([#3858](https://github.com/LucasSantana-Dev/Lucky/issues/3858)) ([eb5a635](https://github.com/LucasSantana-Dev/Lucky/commit/eb5a6359cbbb14fbd73b46579bea64b1a291578d))
* **bot:** answer commands in one call instead of two ([#3870](https://github.com/LucasSantana-Dev/Lucky/issues/3870)) ([a550c01](https://github.com/LucasSantana-Dev/Lucky/commit/a550c01b0b74afa6bdbf7244277c7045c26c4310))
* **bot:** count the servers for metrics every 5 minutes ([#3857](https://github.com/LucasSantana-Dev/Lucky/issues/3857)) ([0681023](https://github.com/LucasSantana-Dev/Lucky/commit/06810237407e3347ca7cf61cc0584517a20791af))
* **bot:** find the next Spotify song's match before it is due ([#3869](https://github.com/LucasSantana-Dev/Lucky/issues/3869)) ([869426f](https://github.com/LucasSantana-Dev/Lucky/commit/869426f53200f3660a390a089d0af83c2452fa92))
* **bot:** look for the station's first song while Discord confirms the click ([#3878](https://github.com/LucasSantana-Dev/Lucky/issues/3878)) ([858bcb0](https://github.com/LucasSantana-Dev/Lucky/commit/858bcb0aca3469befae7e2f0546e430efb4396b6))
* **bot:** start the /play search while Discord acknowledges it ([#3871](https://github.com/LucasSantana-Dev/Lucky/issues/3871)) ([2082592](https://github.com/LucasSantana-Dev/Lucky/commit/2082592cc25f62101cc32c2f9dfd844805c9c762))
* **monitoring:** stop tracing health checks and metric scrapes ([#3865](https://github.com/LucasSantana-Dev/Lucky/issues/3865)) ([d3a87d1](https://github.com/LucasSantana-Dev/Lucky/commit/d3a87d1ad0248d1a4e97ff1dd4d8c334e28a9a19))
* **player:** stop retrying YouTube without a login so often ([#3861](https://github.com/LucasSantana-Dev/Lucky/issues/3861)) ([1882f62](https://github.com/LucasSantana-Dev/Lucky/commit/1882f622cc679fc0feafe2b91d6302573fbe99ff))

## [2.117.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.116.0...v2.117.0) (2026-12-23)


### Features

* **player:** bound session restores and diagnose audio pressure ([#3835](https://github.com/LucasSantana-Dev/Lucky/issues/3835)) ([04707a8](https://github.com/LucasSantana-Dev/Lucky/commit/04707a814134e5a227530305ce0a26d631887f7a))


### Bug Fixes

* **admin:** count a live session as active only when someone is listening ([#3837](https://github.com/LucasSantana-Dev/Lucky/issues/3837)) ([a276717](https://github.com/LucasSantana-Dev/Lucky/commit/a276717cb98e43eb107b3960f94ca54a10751c5a))
* **auth:** restart the login once when its state is lost ([#3846](https://github.com/LucasSantana-Dev/Lucky/issues/3846)) ([b53e012](https://github.com/LucasSantana-Dev/Lucky/commit/b53e012651d29e818d26a7e32e48326266c8c15d))
* **autoplay:** search SoundCloud when YouTube search stops answering ([#3839](https://github.com/LucasSantana-Dev/Lucky/issues/3839)) ([61a5710](https://github.com/LucasSantana-Dev/Lucky/commit/61a571056d71421287f6648d8213b5e6f60b0f31))
* **bot:** answer the Stop button with a success card ([#3848](https://github.com/LucasSantana-Dev/Lucky/issues/3848)) ([b088005](https://github.com/LucasSantana-Dev/Lucky/commit/b08800568e177434cf076ac10be1803c11f3bdbd))
* **ci:** refuse fork PRs in the review workflow and count only its own reviews ([#3847](https://github.com/LucasSantana-Dev/Lucky/issues/3847)) ([e29e4fa](https://github.com/LucasSantana-Dev/Lucky/commit/e29e4fa7b3942008ca6ab29feabae8a36ea29d70))
* **music:** answer /effects in time and set filters instead of toggling ([#3842](https://github.com/LucasSantana-Dev/Lucky/issues/3842)) ([31cf523](https://github.com/LucasSantana-Dev/Lucky/commit/31cf5230004fc9d32ff2e317eb085817872420af))
* **player:** find uploads with cut, joined or symbol titles ([#3840](https://github.com/LucasSantana-Dev/Lucky/issues/3840)) ([ec5b62d](https://github.com/LucasSantana-Dev/Lucky/commit/ec5b62d254ce34dc6dfea35c3ccda4826dcb95f9))
* **player:** hold a track that starts in an empty 24/7 call ([#3838](https://github.com/LucasSantana-Dev/Lucky/issues/3838)) ([783e38b](https://github.com/LucasSantana-Dev/Lucky/commit/783e38b4d0e3b716c9955806bd1e60d1d86fd413))
* **player:** search YouTube when a SoundCloud upload cannot be streamed ([#3841](https://github.com/LucasSantana-Dev/Lucky/issues/3841)) ([0bd11fe](https://github.com/LucasSantana-Dev/Lucky/commit/0bd11fe76d7f830760510c69340ab6995f2b6054))
* **player:** stop /play from waiting on a silent YouTube search ([#3844](https://github.com/LucasSantana-Dev/Lucky/issues/3844)) ([4f1ff6c](https://github.com/LucasSantana-Dev/Lucky/commit/4f1ff6cd540740da73db386f116abe0b58e8836f))


### Performance Improvements

* **bot:** ask Discord less often about servers the owner is not in ([#3845](https://github.com/LucasSantana-Dev/Lucky/issues/3845)) ([b37319f](https://github.com/LucasSantana-Dev/Lucky/commit/b37319fb67c745fb4b6cba6ddb9e035482f07873))
* **player:** ask YouTube for one logged-in client instead of two ([#3843](https://github.com/LucasSantana-Dev/Lucky/issues/3843)) ([ee3766f](https://github.com/LucasSantana-Dev/Lucky/commit/ee3766fd512fe42e765ffd63fd3d677eeda6baf9))
* **web:** load the signed-in shell only after sign-in ([#3849](https://github.com/LucasSantana-Dev/Lucky/issues/3849)) ([240053b](https://github.com/LucasSantana-Dev/Lucky/commit/240053b0e9b4fbb91a215a9a5209c6c764d7b786))

## [2.116.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.115.0...v2.116.0) (2026-12-21)


### Features

* **player:** trace audio quality from source to voice playback ([#3832](https://github.com/LucasSantana-Dev/Lucky/issues/3832)) ([f57ac76](https://github.com/LucasSantana-Dev/Lucky/commit/f57ac767f6dec8f7464e34f3442eeda0c3033f76))


### Bug Fixes

* **bot:** pause empty 24/7 restores after buffering ([#3828](https://github.com/LucasSantana-Dev/Lucky/issues/3828)) ([a31669d](https://github.com/LucasSantana-Dev/Lucky/commit/a31669dd763e2c69de00bf58fba8df5817835efb))
* **bot:** prioritize voice playback during resource contention ([#3827](https://github.com/LucasSantana-Dev/Lucky/issues/3827)) ([0a1e6a4](https://github.com/LucasSantana-Dev/Lucky/commit/0a1e6a49d5f4057fa5326398283db0bf9e8c4685))
* **player:** prevent nested spotify fallback loops ([#3826](https://github.com/LucasSantana-Dev/Lucky/issues/3826)) ([c23d4e5](https://github.com/LucasSantana-Dev/Lucky/commit/c23d4e5bbc2aec7871d57a0504778b6e4c0f75a9))
* **player:** skip disabled compressor and reverb on fresh queues ([#3829](https://github.com/LucasSantana-Dev/Lucky/issues/3829)) ([c56dc84](https://github.com/LucasSantana-Dev/Lucky/commit/c56dc8423bc416ae77432239c0da2f77a88c3a28))

## [2.115.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.114.1...v2.115.0) (2026-12-21)


### Features

* **bot:** measure potential prewarm gains across queue transitions ([#3825](https://github.com/LucasSantana-Dev/Lucky/issues/3825)) ([a7b38bc](https://github.com/LucasSantana-Dev/Lucky/commit/a7b38bc83e9a162db21cb06950f186f3281b844b))


### Bug Fixes

* **admin:** show 24/7 queues waiting in an empty call apart from live sessions ([#3820](https://github.com/LucasSantana-Dev/Lucky/issues/3820)) ([40c1571](https://github.com/LucasSantana-Dev/Lucky/commit/40c1571851f9420cb755db3c1d5c2a595568570b))
* **bot:** do not let startup timeouts open the yt-dlp breaker ([#3822](https://github.com/LucasSantana-Dev/Lucky/issues/3822)) ([efcb9d8](https://github.com/LucasSantana-Dev/Lucky/commit/efcb9d8dcc558ae9a098d6faa81260916fd8c337))
* **bot:** restore handed-over guilds nobody hears after the ones people hear ([#3823](https://github.com/LucasSantana-Dev/Lucky/issues/3823)) ([d329ef8](https://github.com/LucasSantana-Dev/Lucky/commit/d329ef834e5274724562ff947b743e9443add49c))

## [2.114.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.114.0...v2.114.1) (2026-12-19)


### Bug Fixes

* **autoplay:** retune three scorer weights from the offline quality read ([#3819](https://github.com/LucasSantana-Dev/Lucky/issues/3819)) ([81c37c9](https://github.com/LucasSantana-Dev/Lucky/commit/81c37c9d4d5c69ef5873d614c4d27fe525c9a021))
* **bot:** give each yt-dlp run its own copy of the YouTube cookies ([#3817](https://github.com/LucasSantana-Dev/Lucky/issues/3817)) ([e414d30](https://github.com/LucasSantana-Dev/Lucky/commit/e414d3057afdd29ec382f220136bafbc2740bcc3))
* **invite:** do not count link-preview crawlers as invite clicks ([#3814](https://github.com/LucasSantana-Dev/Lucky/issues/3814)) ([5d63b2e](https://github.com/LucasSantana-Dev/Lucky/commit/5d63b2e00dfd3b157ffb6febb1967a360d34c3ce))
* **shared:** name the caller when the same Spotify answer is read in a loop ([#3818](https://github.com/LucasSantana-Dev/Lucky/issues/3818)) ([cef63b7](https://github.com/LucasSantana-Dev/Lucky/commit/cef63b7506ce18ccc4a3bb103aa13978129c236a))

## [2.114.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.113.1...v2.114.0) (2026-12-18)


### Features

* **bot:** say the bot is back when an outage lost the session ([#3808](https://github.com/LucasSantana-Dev/Lucky/issues/3808)) ([db23134](https://github.com/LucasSantana-Dev/Lucky/commit/db2313453c83f23db1f729d5bfc2fe4aca5845f1))
* **frontend:** load the track history page through GraphQL ([#3809](https://github.com/LucasSantana-Dev/Lucky/issues/3809)) ([754ab6f](https://github.com/LucasSantana-Dev/Lucky/commit/754ab6f5a5327f1445fe23ec3683f08675bc0d9c))
* **invite:** bridge page for Instagram and Facebook in-app browsers ([#3806](https://github.com/LucasSantana-Dev/Lucky/issues/3806)) ([9258386](https://github.com/LucasSantana-Dev/Lucky/commit/9258386edd13493d7125f6aacd92b273d3093a52))


### Bug Fixes

* **bot:** keep the /play reply on the track it asked for ([#3810](https://github.com/LucasSantana-Dev/Lucky/issues/3810)) ([d3242b1](https://github.com/LucasSantana-Dev/Lucky/commit/d3242b166898833566fa7f477315ce33337b6c1d))
* **bot:** skip a /play search hit that has nothing to do with the query ([#3811](https://github.com/LucasSantana-Dev/Lucky/issues/3811)) ([327cba9](https://github.com/LucasSantana-Dev/Lucky/commit/327cba9f09a1fbea104ada38f32778480a5a0c57))

## [2.113.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.113.0...v2.113.1) (2026-12-18)


### Bug Fixes

* **backend:** limit aliases, depth and cost on /graphql ([#3804](https://github.com/LucasSantana-Dev/Lucky/issues/3804)) ([5eb4df8](https://github.com/LucasSantana-Dev/Lucky/commit/5eb4df8394acde2db7de3fd0c6a9a22198495785))

## [2.113.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.112.1...v2.113.0) (2026-12-18)


### Features

* **backend:** read-only GraphQL endpoint at /graphql ([#3797](https://github.com/LucasSantana-Dev/Lucky/issues/3797)) ([20501ab](https://github.com/LucasSantana-Dev/Lucky/commit/20501abe18504b484d2733744e0d63e4b3b1d76d))
* public live stats page at /stats ([#3800](https://github.com/LucasSantana-Dev/Lucky/issues/3800)) ([35b7efd](https://github.com/LucasSantana-Dev/Lucky/commit/35b7efd9509983ddc6b98d494517d3edc55fcaf9))


### Bug Fixes

* **bot:** end the queue when the bot is removed from a server ([#3793](https://github.com/LucasSantana-Dev/Lucky/issues/3793)) ([7a2a3eb](https://github.com/LucasSantana-Dev/Lucky/commit/7a2a3eb558bcfa482ec11d784d97262e54022319))
* **bot:** treat 16D and other spatial audio uploads as altered versions ([#3794](https://github.com/LucasSantana-Dev/Lucky/issues/3794)) ([b63cff7](https://github.com/LucasSantana-Dev/Lucky/commit/b63cff72f1214bd47b27ce31ef87641ab83ce33c))
* **nginx:** redirect plain http from cloudflare to https ([#3792](https://github.com/LucasSantana-Dev/Lucky/issues/3792)) ([ec5ffc6](https://github.com/LucasSantana-Dev/Lucky/commit/ec5ffc6262a7a10d4772fbd3a6352918a4fd3c60))

## [2.112.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.112.0...v2.112.1) (2026-12-16)


### Bug Fixes

* **backend:** skip sentry for own-origin favicon csp reports ([#3787](https://github.com/LucasSantana-Dev/Lucky/issues/3787)) ([0a9226d](https://github.com/LucasSantana-Dev/Lucky/commit/0a9226d50821d2d037f7a9e419d8624bd070cdac))
* **bot:** bound autoplay seed searches so a slow one cannot sink refill ([#3790](https://github.com/LucasSantana-Dev/Lucky/issues/3790)) ([a428c16](https://github.com/LucasSantana-Dev/Lucky/commit/a428c1664a6f615521af5a84733c3ddc09f0f34f))
* **bot:** match youtube uploads titled in another script or spelling ([#3791](https://github.com/LucasSantana-Dev/Lucky/issues/3791)) ([452bdaa](https://github.com/LucasSantana-Dev/Lucky/commit/452bdaa44e814234167f6f61066d14ffb461f133))
* **bot:** never auto-assign roles with staff permissions on join ([#3783](https://github.com/LucasSantana-Dev/Lucky/issues/3783)) ([73c6f42](https://github.com/LucasSantana-Dev/Lucky/commit/73c6f421dc6aa9f1424f86a57bea4db785db71b8))
* **bot:** report a voice connect timeout once, when recovery gives up ([#3788](https://github.com/LucasSantana-Dev/Lucky/issues/3788)) ([481d42c](https://github.com/LucasSantana-Dev/Lucky/commit/481d42ce80882cef79e5aab1eb8f11f21dea8056))
* **bot:** stop retrying voice status when the channel refuses access ([#3786](https://github.com/LucasSantana-Dev/Lucky/issues/3786)) ([fd9fb89](https://github.com/LucasSantana-Dev/Lucky/commit/fd9fb89612fb5a8e83b4becb6edc066b79a96c75))
* **frontend:** rename admin glossary dialog to end a casing collision ([#3785](https://github.com/LucasSantana-Dev/Lucky/issues/3785)) ([5162535](https://github.com/LucasSantana-Dev/Lucky/commit/5162535002e27578cf42a8f8444462d8052806ad))
* **frontend:** stop stale chunk reload resolving imports to undefined ([#3789](https://github.com/LucasSantana-Dev/Lucky/issues/3789)) ([c8a0179](https://github.com/LucasSantana-Dev/Lucky/commit/c8a01791d87aac22e9a124c7960e963f3931ae5e))

## [2.112.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.111.2...v2.112.0) (2026-12-15)


### Features

* **observability:** Sentry to Discord relay Worker for downtime alerts ([#3780](https://github.com/LucasSantana-Dev/Lucky/issues/3780)) ([6c5c6c4](https://github.com/LucasSantana-Dev/Lucky/commit/6c5c6c4e62cbc57d4f28be7bfbff48ed85e4ffe0))


### Bug Fixes

* **bot:** bring back YouTube search on /play and reject fan remixes ([#3781](https://github.com/LucasSantana-Dev/Lucky/issues/3781)) ([686a562](https://github.com/LucasSantana-Dev/Lucky/commit/686a562a3bae68a0e04c05f4afc2d2f439993da6))
* **bot:** warn when yt-dlp cannot parse the YouTube cookies file ([#3777](https://github.com/LucasSantana-Dev/Lucky/issues/3777)) ([91e45e8](https://github.com/LucasSantana-Dev/Lucky/commit/91e45e8ae241954dd66e4c72292064347c455485))
* **frontend:** reload once when a lazy route chunk was removed by a deploy ([#3779](https://github.com/LucasSantana-Dev/Lucky/issues/3779)) ([8a897f3](https://github.com/LucasSantana-Dev/Lucky/commit/8a897f33fcb9810fa8f0b43821b9cc418c637893))

## [2.111.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.111.1...v2.111.2) (2026-12-14)


### Bug Fixes

* **bot:** bump yt-dlp to 2026.12.12 so YouTube streams resolve again ([#3730](https://github.com/LucasSantana-Dev/Lucky/issues/3730)) ([086535a](https://github.com/LucasSantana-Dev/Lucky/commit/086535a53ed9dcd5f83464be9e112f88c74c4b97))


### Performance Improvements

* **bot:** prewarm the next track 15 s before the end instead of 10 s ([#3728](https://github.com/LucasSantana-Dev/Lucky/issues/3728)) ([1f19d59](https://github.com/LucasSantana-Dev/Lucky/commit/1f19d59f79247549fa4ccc581be3f32b59bdd4c8))

## [2.111.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.111.0...v2.111.1) (2026-12-14)


### Bug Fixes

* apply a language changed on the dashboard right away ([#3722](https://github.com/LucasSantana-Dev/Lucky/issues/3722)) ([445c931](https://github.com/LucasSantana-Dev/Lucky/commit/445c9316deb9ffc088b918b3001dde6f0b6bd3e7))
* **bot:** keep autoplay sessions alive between tracks during deploys ([#3714](https://github.com/LucasSantana-Dev/Lucky/issues/3714)) ([5265091](https://github.com/LucasSantana-Dev/Lucky/commit/5265091973f4a927887759d61449ca693f9cd1be))
* **bot:** keep the query on the /play no-results warning ([#3723](https://github.com/LucasSantana-Dev/Lucky/issues/3723)) ([450f5b7](https://github.com/LucasSantana-Dev/Lucky/commit/450f5b7bdd71203d1eb714b36952be6dfc3d5a4c))
* **bot:** station never starts with a cover, 8D or slowed upload ([#3720](https://github.com/LucasSantana-Dev/Lucky/issues/3720)) ([578c1a0](https://github.com/LucasSantana-Dev/Lucky/commit/578c1a0051ec4a109d2cf74f32726742d93ec80f))
* close the cache loops behind stale panel state and Last.fm seeds ([#3718](https://github.com/LucasSantana-Dev/Lucky/issues/3718)) ([e83dd3c](https://github.com/LucasSantana-Dev/Lucky/commit/e83dd3c02322a7529dde5b0458656152496010fe))
* cut the two N+1 queries from Sentry and log where a refill hangs ([#3716](https://github.com/LucasSantana-Dev/Lucky/issues/3716)) ([901e7a4](https://github.com/LucasSantana-Dev/Lucky/commit/901e7a456c2e2129303cbbb14d8f9021a3aeef23))


### Performance Improvements

* **autoplay:** batch the refill's feedback reads and bound pool waits ([#3719](https://github.com/LucasSantana-Dev/Lucky/issues/3719)) ([bfb61b9](https://github.com/LucasSantana-Dev/Lucky/commit/bfb61b96861c8ad9ebb0e7fc90c07f01dcbd1400))
* **autoplay:** cut the CPU of the refill duplicate checks ([#3717](https://github.com/LucasSantana-Dev/Lucky/issues/3717)) ([7f56c84](https://github.com/LucasSantana-Dev/Lucky/commit/7f56c843916e83b735836b4c57ab911f7720a9ab))
* **backend:** stop the dashboard recap from loading the guild's history ([#3721](https://github.com/LucasSantana-Dev/Lucky/issues/3721)) ([2e8fc72](https://github.com/LucasSantana-Dev/Lucky/commit/2e8fc7246ecce6802bb96b6f175afdb409ab4d07))

## [2.111.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.110.0...v2.111.0) (2026-12-13)


### Features

* **frontend:** streaming-app shell and full player bar ([#3708](https://github.com/LucasSantana-Dev/Lucky/issues/3708)) ([1ff2d10](https://github.com/LucasSantana-Dev/Lucky/commit/1ff2d106a1cdd46b49ee2c4337c65d8bbbd8d149))
* **frontend:** streaming-style admin panel ([#3712](https://github.com/LucasSantana-Dev/Lucky/issues/3712)) ([f00c081](https://github.com/LucasSantana-Dev/Lucky/commit/f00c081cce436cae9243071665f31ca4638ca446))
* **frontend:** streaming-style now playing and this week pages ([#3711](https://github.com/LucasSantana-Dev/Lucky/issues/3711)) ([4068888](https://github.com/LucasSantana-Dev/Lucky/commit/4068888d3a0b60d12b7e04fbaf001c888de86a7d))
* **frontend:** streaming-style public site ([#3713](https://github.com/LucasSantana-Dev/Lucky/issues/3713)) ([f88906a](https://github.com/LucasSantana-Dev/Lucky/commit/f88906abce4334930de2ac6062caab44583f76eb))
* **shared:** ask for Set Voice Channel Status in the invite ([#3710](https://github.com/LucasSantana-Dev/Lucky/issues/3710)) ([d206daa](https://github.com/LucasSantana-Dev/Lucky/commit/d206daa6268d9830a5824876fc94b744ebd6cf7e))


### Bug Fixes

* **backend:** rate limit writes before the RBAC check ([#3704](https://github.com/LucasSantana-Dev/Lucky/issues/3704)) ([fd01206](https://github.com/LucasSantana-Dev/Lucky/commit/fd01206e8ca8831f7a0e5c1abcbb1a408fde269d)), closes [#2247](https://github.com/LucasSantana-Dev/Lucky/issues/2247)
* **deps:** bump discord-player-youtubei from 3.1.0 to 3.1.4 ([#3565](https://github.com/LucasSantana-Dev/Lucky/issues/3565)) ([15f85bd](https://github.com/LucasSantana-Dev/Lucky/commit/15f85bd5dfc5b288fb6398cb4db7aeddfa5ccede))
* **deps:** bump react-i18next to 18 ([#3706](https://github.com/LucasSantana-Dev/Lucky/issues/3706)) ([53e0f21](https://github.com/LucasSantana-Dev/Lucky/commit/53e0f2191cacc05bdd22cb86ed871a06b177fb08))
* **deps:** bump the minor-patch group across 1 directory with 46 updates ([#3703](https://github.com/LucasSantana-Dev/Lucky/issues/3703)) ([8e0f32f](https://github.com/LucasSantana-Dev/Lucky/commit/8e0f32f96f8b751a414ab1e6ed01c7a5e719e1d5))
* **deps:** bump youtube-dl-exec from 3.1.19 to 3.1.20 ([#3564](https://github.com/LucasSantana-Dev/Lucky/issues/3564)) ([e1d4b10](https://github.com/LucasSantana-Dev/Lucky/commit/e1d4b108c2cbc63831fca375c4cb16e14f5cb1e8))
* **shared:** delete support reports after 180 days ([#3700](https://github.com/LucasSantana-Dev/Lucky/issues/3700)) ([ac2fcb9](https://github.com/LucasSantana-Dev/Lucky/commit/ac2fcb9a9fdb5728d77c4dc261ba93f4847bcc84))

## [2.110.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.109.0...v2.110.0) (2026-12-13)


### Features

* **bot:** count distinct weekly and monthly listeners ([#3693](https://github.com/LucasSantana-Dev/Lucky/issues/3693)) ([9891282](https://github.com/LucasSantana-Dev/Lucky/commit/9891282816d4d2e805e90c493f98816072125d54))


### Bug Fixes

* **bot:** run autoplay seed searches four at a time so refills meet their deadline ([#3692](https://github.com/LucasSantana-Dev/Lucky/issues/3692)) ([a544c27](https://github.com/LucasSantana-Dev/Lucky/commit/a544c270b74ba003a770620bd7e8e572a43d55bb))


### Performance Improvements

* **bot:** overlap autoplay seed searches with the recommendation collector ([#3695](https://github.com/LucasSantana-Dev/Lucky/issues/3695)) ([6a4f0c6](https://github.com/LucasSantana-Dev/Lucky/commit/6a4f0c695946a7397ba2bd1f763a8a56aa927bee))

## [2.109.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.108.0...v2.109.0) (2026-12-11)


### Features

* **bot:** live end time, safer Stop and web player link on the now playing card ([#3688](https://github.com/LucasSantana-Dev/Lucky/issues/3688)) ([60940bd](https://github.com/LucasSantana-Dev/Lucky/commit/60940bd3bd4cebb596f32f85f38479a0d6656ecc))
* **bot:** modern now playing card with big cover and one-line footer ([#3685](https://github.com/LucasSantana-Dev/Lucky/issues/3685)) ([dba9653](https://github.com/LucasSantana-Dev/Lucky/commit/dba965375ed5b82b5692a3aa46c5d88dcb2c85de))


### Bug Fixes

* **bot:** route the feedback modal submit on its id so reports are not lost ([#3686](https://github.com/LucasSantana-Dev/Lucky/issues/3686)) ([2307cb1](https://github.com/LucasSantana-Dev/Lucky/commit/2307cb140f2a5d8dd2da478f4a9ebe3cc4acedeb))

## [2.108.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.107.4...v2.108.0) (2026-12-09)


### Features

* **recap:** drop the comeback card and store every mix click ([#3682](https://github.com/LucasSantana-Dev/Lucky/issues/3682)) ([34c452a](https://github.com/LucasSantana-Dev/Lucky/commit/34c452a2235047446a9ea36cafc56a45e31cba40))


### Bug Fixes

* **bot:** offer the server playlist once a month, not once a day ([#3684](https://github.com/LucasSantana-Dev/Lucky/issues/3684)) ([6ba96a6](https://github.com/LucasSantana-Dev/Lucky/commit/6ba96a65c744e71245611230a7e6d9b38ce9236a))

## [2.107.4](https://github.com/LucasSantana-Dev/Lucky/compare/v2.107.3...v2.107.4) (2026-12-08)


### Bug Fixes

* **bot:** bump yt-dlp to 2026.12.6 so YouTube formats resolve again ([#3680](https://github.com/LucasSantana-Dev/Lucky/issues/3680)) ([637690a](https://github.com/LucasSantana-Dev/Lucky/commit/637690ab82e869b08e9fd05f4e383f98cbbfefc6))
* **bot:** let Back work on a repeating queue and after a shuffle ([#3679](https://github.com/LucasSantana-Dev/Lucky/issues/3679)) ([3491af7](https://github.com/LucasSantana-Dev/Lucky/commit/3491af7d753bd86217166ab2610c1102dd6ca8f8))
* **bot:** retry the voice connect three times with backoff before leaving ([#3678](https://github.com/LucasSantana-Dev/Lucky/issues/3678)) ([2624179](https://github.com/LucasSantana-Dev/Lucky/commit/2624179664a6ddceae0d503b5661018788d652ce))
* **db:** drop redundant indexes and index the hot lookups ([#3644](https://github.com/LucasSantana-Dev/Lucky/issues/3644)) ([a0d797d](https://github.com/LucasSantana-Dev/Lucky/commit/a0d797d767abbe17e9c6de549b6a6adc4b92e92a))

## [2.107.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.107.2...v2.107.3) (2026-12-08)


### Bug Fixes

* **bot:** reapply the audio lot after the watchdog hotfix ([#3675](https://github.com/LucasSantana-Dev/Lucky/issues/3675)) ([24df326](https://github.com/LucasSantana-Dev/Lucky/commit/24df326a11e787b056ddcbba8f8078c540544275))

## [2.107.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.107.1...v2.107.2) (2026-12-08)


### Bug Fixes

* **bot:** reapply the audio changes held back from 2.107.0 ([#3670](https://github.com/LucasSantana-Dev/Lucky/issues/3670)) ([c4a9eab](https://github.com/LucasSantana-Dev/Lucky/commit/c4a9eab9a03e7e5ab56fead41f915e47ff5fd8e5))
* **bot:** stop the watchdog replaying a dead track forever ([#3673](https://github.com/LucasSantana-Dev/Lucky/issues/3673)) ([3cf34c4](https://github.com/LucasSantana-Dev/Lucky/commit/3cf34c4ff87420a8e488ff288142ecde22d0183a))
* **deploy:** never let the owner's admin servers hold a deploy ([#3671](https://github.com/LucasSantana-Dev/Lucky/issues/3671)) ([19dbad3](https://github.com/LucasSantana-Dev/Lucky/commit/19dbad339389ab4a7cdfe79401982e606c9836e8))


### Reverts

* hold the audio lot back from the watchdog hotfix ([#3674](https://github.com/LucasSantana-Dev/Lucky/issues/3674)) ([eee72e2](https://github.com/LucasSantana-Dev/Lucky/commit/eee72e24d55b7b9c0444c0662ff03726679e4063))

## [2.107.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.107.0...v2.107.1) (2026-12-07)


### Bug Fixes

* **bot:** bring a deploy swap's silence under 7 s ([#3663](https://github.com/LucasSantana-Dev/Lucky/issues/3663)) ([d22aa5d](https://github.com/LucasSantana-Dev/Lucky/commit/d22aa5df5a06f620250b871190227acf4d0b1b01))
* **bot:** let the graceful shutdown own SIGTERM so the lease is released ([#3662](https://github.com/LucasSantana-Dev/Lucky/issues/3662)) ([6d3fe08](https://github.com/LucasSantana-Dev/Lucky/commit/6d3fe08f0ae2dd79beaa4aedd5f05260f8101e60))
* **bot:** make the web player's volume slider change the volume ([#3656](https://github.com/LucasSantana-Dev/Lucky/issues/3656)) ([c675031](https://github.com/LucasSantana-Dev/Lucky/commit/c6750313dbcef671a569517035ab0ad33e467911))
* **deploy:** count only new migrations as a schema change ([#3661](https://github.com/LucasSantana-Dev/Lucky/issues/3661)) ([5ef5cc6](https://github.com/LucasSantana-Dev/Lucky/commit/5ef5cc66dcee39ec325513d7fb9cb58763f3bd35))
* **play:** never play a hit that is not the Deezer song ([#3669](https://github.com/LucasSantana-Dev/Lucky/issues/3669)) ([02ac4ae](https://github.com/LucasSantana-Dev/Lucky/commit/02ac4ae5f4a4b9e6ea2ef16c5a3478fc52ff0a8d))
* **render:** bump serde_json for RUSTSEC-2026-0649 ([#3667](https://github.com/LucasSantana-Dev/Lucky/issues/3667)) ([0b1342b](https://github.com/LucasSantana-Dev/Lucky/commit/0b1342be7ac23626f6f0b573d745619eafdde344))

## [2.107.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.106.0...v2.107.0) (2026-12-07)


### Features

* **frontend:** rebuild musical taste page as shelves with instant likes ([#3655](https://github.com/LucasSantana-Dev/Lucky/issues/3655)) ([950e400](https://github.com/LucasSantana-Dev/Lucky/commit/950e4004126e9ddac722b1f8b1f6a6db503692af))
* hide the server management suite behind MANAGEMENT_SUITE ([#3629](https://github.com/LucasSantana-Dev/Lucky/issues/3629)) ([e7f13b3](https://github.com/LucasSantana-Dev/Lucky/commit/e7f13b379f5257568845275299fd81c3d3f973fd))
* **taste:** faster similar artists, no repeats and easy removal on musical taste ([#3657](https://github.com/LucasSantana-Dev/Lucky/issues/3657)) ([482db2d](https://github.com/LucasSantana-Dev/Lucky/commit/482db2d06b3c594d44bbe098938df15303c47981))
* **taste:** grids instead of sideways rows and missing photos filled in ([#3659](https://github.com/LucasSantana-Dev/Lucky/issues/3659)) ([ffda94a](https://github.com/LucasSantana-Dev/Lucky/commit/ffda94aee937717b3a3e3cb81a306f6b28d4b675))


### Bug Fixes

* **autoplay:** stop autoplay from looping on an artist nobody asked for ([#3658](https://github.com/LucasSantana-Dev/Lucky/issues/3658)) ([c4876f2](https://github.com/LucasSantana-Dev/Lucky/commit/c4876f2d34d71d3bded405f122003ff8002be051))
* **bot:** keep a listening session whole across a deploy ([#3624](https://github.com/LucasSantana-Dev/Lucky/issues/3624)) ([e1d83fd](https://github.com/LucasSantana-Dev/Lucky/commit/e1d83fdde936e9e0edaea260c405bffc3bb88893))
* **bot:** keep the music /leaderboard out of the management suite ([#3640](https://github.com/LucasSantana-Dev/Lucky/issues/3640)) ([3c19edf](https://github.com/LucasSantana-Dev/Lucky/commit/3c19edfa1f6fb9f9d6e19410400f761864fa6cdd))
* **bot:** let autoplay feedback answers leave the chat on their own ([#3653](https://github.com/LucasSantana-Dev/Lucky/issues/3653)) ([42baf20](https://github.com/LucasSantana-Dev/Lucky/commit/42baf207fbf1698b85b7fa6eca6a34f5fa2bed97))
* **music:** stop button and web stop no longer play again after a minute ([#3645](https://github.com/LucasSantana-Dev/Lucky/issues/3645)) ([d1b8972](https://github.com/LucasSantana-Dev/Lucky/commit/d1b8972c98eded88571f20bfd4d70a03b478f8ed))
* **settings:** remove nine panel settings that never changed anything ([#3649](https://github.com/LucasSantana-Dev/Lucky/issues/3649)) ([9494888](https://github.com/LucasSantana-Dev/Lucky/commit/9494888e92fb8749a025e541dfd1e6ba6bb848e2))
* **web:** show the cover, the right time and a working volume in the player ([#3654](https://github.com/LucasSantana-Dev/Lucky/issues/3654)) ([ddea1ce](https://github.com/LucasSantana-Dev/Lucky/commit/ddea1ce0eb2f2d48abdb8dcb06de1eafa460bbe1))

## [2.106.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.105.0...v2.106.0) (2026-12-06)


### Features

* **recap:** focus the weekly recap on the mix, with a topic per server ([#3623](https://github.com/LucasSantana-Dev/Lucky/issues/3623)) ([0b778a3](https://github.com/LucasSantana-Dev/Lucky/commit/0b778a3e87ff5189cd8d7ee2426cff7a7d2c2039))


### Bug Fixes

* **bot:** accept YouTube uploads of subtitle, symbol-only and censored titles ([#3622](https://github.com/LucasSantana-Dev/Lucky/issues/3622)) ([00a0074](https://github.com/LucasSantana-Dev/Lucky/commit/00a00747951292c5032406cd8df3cdf382654227))
* **flags:** make every admin flag do what it says and group them by kind ([#3619](https://github.com/LucasSantana-Dev/Lucky/issues/3619)) ([3bc6303](https://github.com/LucasSantana-Dev/Lucky/commit/3bc630342b74c686e72418ffd1e0f9ff43440e16))

## [2.105.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.104.0...v2.105.0) (2026-12-06)


### Features

* **admin:** own sidebar under /admin and tables that fit the screen ([#3612](https://github.com/LucasSantana-Dev/Lucky/issues/3612)) ([5a6997f](https://github.com/LucasSantana-Dev/Lucky/commit/5a6997f34c83998c45d5c0c54a88c75f649ff4a3))
* **bot:** ask the owner why when a server removes the bot ([#3611](https://github.com/LucasSantana-Dev/Lucky/issues/3611)) ([029c913](https://github.com/LucasSantana-Dev/Lucky/commit/029c9139a7a1d888451edc47bbaea39f3ca64e03))
* **bot:** name /play searches on the Deezer catalog first ([#3613](https://github.com/LucasSantana-Dev/Lucky/issues/3613)) ([07fc64c](https://github.com/LucasSantana-Dev/Lucky/commit/07fc64c5d6aebf9b2958f12cbafeaa560a567ca7))
* **bot:** resolve Last.fm autoplay picks through the Deezer catalog ([#3615](https://github.com/LucasSantana-Dev/Lucky/issues/3615)) ([0d2e316](https://github.com/LucasSantana-Dev/Lucky/commit/0d2e31640d62727e3a2f2a55064a8303f036dd54))
* **bot:** take /play typing suggestions from Deezer first ([#3609](https://github.com/LucasSantana-Dev/Lucky/issues/3609)) ([7b53e3b](https://github.com/LucasSantana-Dev/Lucky/commit/7b53e3b44a241788145d282dc9f90e46af3112e6))
* **deploy:** hand each server to the standby at its own track end ([#3616](https://github.com/LucasSantana-Dev/Lucky/issues/3616)) ([ead7772](https://github.com/LucasSantana-Dev/Lucky/commit/ead7772e9617c3fdba95159801d729be3f057dc4))
* **frontend:** give each docs page its own indexable URL ([#3599](https://github.com/LucasSantana-Dev/Lucky/issues/3599)) ([84b9788](https://github.com/LucasSantana-Dev/Lucky/commit/84b978826037885eefa1bda484d0caca54ab2bfc))
* **i18n:** reply in the user's Discord language when the server has not chosen one ([#3601](https://github.com/LucasSantana-Dev/Lucky/issues/3601)) ([f404f24](https://github.com/LucasSantana-Dev/Lucky/commit/f404f24f90f69146b1c45da586cf6ddf40577611))
* **panel:** take dashboard search and artist photos from Deezer first ([#3608](https://github.com/LucasSantana-Dev/Lucky/issues/3608)) ([3de628d](https://github.com/LucasSantana-Dev/Lucky/commit/3de628d1e6686638ce14a7e387dae43e07c1a00a))


### Bug Fixes

* **autoplay:** cap autoplay Spotify searches per hour so the quota stays for requests ([#3606](https://github.com/LucasSantana-Dev/Lucky/issues/3606)) ([e54ebfe](https://github.com/LucasSantana-Dev/Lucky/commit/e54ebfe85dd01ac4e01e691adf21b1b1b5afc6ab))
* **bot:** fall back to YouTube and SoundCloud when the server playlist search misses ([#3604](https://github.com/LucasSantana-Dev/Lucky/issues/3604)) ([f29e9eb](https://github.com/LucasSantana-Dev/Lucky/commit/f29e9eb0ce32341d3fdbab40d2c27c88f6b6e651))
* **bot:** keep /play typing suggestions working while Spotify is blocked ([#3607](https://github.com/LucasSantana-Dev/Lucky/issues/3607)) ([12684db](https://github.com/LucasSantana-Dev/Lucky/commit/12684db1bca434c445c552b1b5b68fa5c4b3ba4e))
* **bot:** keep a requester for autoplay after a restart or bot handover ([#3602](https://github.com/LucasSantana-Dev/Lucky/issues/3602)) ([6fa8084](https://github.com/LucasSantana-Dev/Lucky/commit/6fa8084e9507312e396ea67f1fcfdb9d9453cad6))
* **bot:** keep the track position saved at shutdown ([#3595](https://github.com/LucasSantana-Dev/Lucky/issues/3595)) ([88b037e](https://github.com/LucasSantana-Dev/Lucky/commit/88b037e1aa3d882c3511b5fdab0faaf2fba06ef0))
* **bot:** play the artist's own upload when only its length differs ([#3603](https://github.com/LucasSantana-Dev/Lucky/issues/3603)) ([c3bd09b](https://github.com/LucasSantana-Dev/Lucky/commit/c3bd09b0822516ceea86236172769323fa88603c))
* **bot:** stop false handover and startup sweep warnings ([#3605](https://github.com/LucasSantana-Dev/Lucky/issues/3605)) ([0365c06](https://github.com/LucasSantana-Dev/Lucky/commit/0365c0633410b9807bc0fc5e17a2adde4a490cad))
* **frontend:** add main landmarks, fix heading order and underline changelog links ([#3600](https://github.com/LucasSantana-Dev/Lucky/issues/3600)) ([2c72f2f](https://github.com/LucasSantana-Dev/Lucky/commit/2c72f2f80a1f480d03b78ee8344974d9bf3f35ff))


### Performance Improvements

* **frontend:** load non-English locales on demand and keep forms off the first load ([#3597](https://github.com/LucasSantana-Dev/Lucky/issues/3597)) ([e688c55](https://github.com/LucasSantana-Dev/Lucky/commit/e688c55052882f4ab3e0356b325dce6a9d46bacf))
* **frontend:** serve the landing demo and the logo as WebP ([#3598](https://github.com/LucasSantana-Dev/Lucky/issues/3598)) ([1bd7b96](https://github.com/LucasSantana-Dev/Lucky/commit/1bd7b9634c41e939375540b3a9ac7c43f0c9b5b3))

## [2.104.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.103.0...v2.104.0) (2026-12-06)


### Features

* **bot:** one-time DM to the top requester of a quiet guild ([#3593](https://github.com/LucasSantana-Dev/Lucky/issues/3593)) ([f948b88](https://github.com/LucasSantana-Dev/Lucky/commit/f948b88cf63e7bcb3332ea4621b90167cf8bac06))

## [2.103.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.102.0...v2.103.0) (2026-12-06)


### Features

* **backend:** admin panel metrics API and role-based read access ([#3585](https://github.com/LucasSantana-Dev/Lucky/issues/3585)) ([a3e3244](https://github.com/LucasSantana-Dev/Lucky/commit/a3e32447ef9680d35920869594f350fd17ec59ac))
* **bot:** boot as a standby next to a running bot and take over on request ([#3579](https://github.com/LucasSantana-Dev/Lucky/issues/3579)) ([f1009da](https://github.com/LucasSantana-Dev/Lucky/commit/f1009da194e712b1967af660fba2c7c7ebf5b83a))
* **bot:** idea form for the ideas forum with credited embed posts ([#3591](https://github.com/LucasSantana-Dev/Lucky/issues/3591)) ([cf787fd](https://github.com/LucasSantana-Dev/Lucky/commit/cf787fd36e19c1126de97e74cda6401c1e73b883))
* **deploy:** hand the bot over to a standby replica instead of recreating it ([#3580](https://github.com/LucasSantana-Dev/Lucky/issues/3580)) ([2fa2a72](https://github.com/LucasSantana-Dev/Lucky/commit/2fa2a721d6909ab56e2d10678be3dec8722b0b95))
* **frontend:** admin panel with metrics, filters, legends and role-based views ([#3588](https://github.com/LucasSantana-Dev/Lucky/issues/3588)) ([b6c27ac](https://github.com/LucasSantana-Dev/Lucky/commit/b6c27ac95a45d9c2c7c63c68574cfe8352ad2c42))
* **observability:** explain every Grafana panel in plain language and show why music sessions end ([#3584](https://github.com/LucasSantana-Dev/Lucky/issues/3584)) ([8b7f995](https://github.com/LucasSantana-Dev/Lucky/commit/8b7f99595d5863623ffe0a0c46cf28e91891d530))


### Bug Fixes

* **copy:** drop no-paywall promises and price comparisons ([#3586](https://github.com/LucasSantana-Dev/Lucky/issues/3586)) ([0da5748](https://github.com/LucasSantana-Dev/Lucky/commit/0da57485c65a2864a9e8c92ae2b383ed327ac89f))

## [2.102.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.101.0...v2.102.0) (2026-12-06)


### Features

* **backend:** tie each invite click to the guild it added ([#3575](https://github.com/LucasSantana-Dev/Lucky/issues/3575)) ([1134cab](https://github.com/LucasSantana-Dev/Lucky/commit/1134cabbf8c123d9df97549e2a56eff72e1809f5))
* **bot:** add a personal card to the yearly retrospective ([#3571](https://github.com/LucasSantana-Dev/Lucky/issues/3571)) ([4dd11ff](https://github.com/LucasSantana-Dev/Lucky/commit/4dd11ff60cd717b5da9b21c7152ffc6c3d7c4eaa))
* **bot:** compute and log the deploy swap plan by server stage ([#3578](https://github.com/LucasSantana-Dev/Lucky/issues/3578)) ([e0a415a](https://github.com/LucasSantana-Dev/Lucky/commit/e0a415a05126ebf2727b31e0d4dd0b7ff7dff6f1))
* **bot:** record why each music session ended and the context of a guild leave ([#3574](https://github.com/LucasSantana-Dev/Lucky/issues/3574)) ([d3710b4](https://github.com/LucasSantana-Dev/Lucky/commit/d3710b4d9c48c78bbba45cb9314fe12720aaaeaa))
* **bot:** server playlist cover card, numbered tracklist and /play entry ([#3570](https://github.com/LucasSantana-Dev/Lucky/issues/3570)) ([5f64a12](https://github.com/LucasSantana-Dev/Lucky/commit/5f64a12b24fa7ec85e4daff9ddbb8d5f05c8a0f3))


### Bug Fixes

* **bot:** match romanized japanese titles spelled another way on youtube ([#3572](https://github.com/LucasSantana-Dev/Lucky/issues/3572)) ([21bddb3](https://github.com/LucasSantana-Dev/Lucky/commit/21bddb35aba3a740e6d0791458524a1ce959a0f3))
* **bot:** skip the week comparison on a new guild's first recap ([#3573](https://github.com/LucasSantana-Dev/Lucky/issues/3573)) ([28add1f](https://github.com/LucasSantana-Dev/Lucky/commit/28add1f94b9f8dedfbc699b689e8df4b32fa6969))
* **bot:** start the watchdog scan that catches sessions stalled mid-track ([#3582](https://github.com/LucasSantana-Dev/Lucky/issues/3582)) ([6cd3cc2](https://github.com/LucasSantana-Dev/Lucky/commit/6cd3cc273db36818ba7c57975a349cc83af827f1))
* **bot:** try the next YouTube hit when the pick is unplayable and accept translated titles on the artist's channel ([#3568](https://github.com/LucasSantana-Dev/Lucky/issues/3568)) ([581e0bb](https://github.com/LucasSantana-Dev/Lucky/commit/581e0bbe2381f623a2959ba884437cd5aa36b5da))


### Performance Improvements

* **bot:** restore music sessions first on startup to shorten the deploy pause ([#3576](https://github.com/LucasSantana-Dev/Lucky/issues/3576)) ([ca30fc6](https://github.com/LucasSantana-Dev/Lucky/commit/ca30fc6e067b56431abdcd6c3ffd8d311305028d))
* **bot:** start the saved track's yt-dlp at boot to shorten the deploy pause ([#3577](https://github.com/LucasSantana-Dev/Lucky/issues/3577)) ([1c1c69d](https://github.com/LucasSantana-Dev/Lucky/commit/1c1c69d8254741607b0947c5152159851de8ce9e))

## [2.101.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.100.0...v2.101.0) (2026-12-05)


### Features

* **bot:** explain silent voice leaves and give /247 a way to start music ([#3560](https://github.com/LucasSantana-Dev/Lucky/issues/3560)) ([44d7a3d](https://github.com/LucasSantana-Dev/Lucky/commit/44d7a3d2caa979674f14f90bec4eb665898f8370))
* **bot:** post the first recap from one play in a guild's first week ([#3558](https://github.com/LucasSantana-Dev/Lucky/issues/3558)) ([d8c33f7](https://github.com/LucasSantana-Dev/Lucky/commit/d8c33f711fcc9df0011efb0d7aba5325545c11c1))
* **bot:** start the welcome station with a song everyone knows ([#3557](https://github.com/LucasSantana-Dev/Lucky/issues/3557)) ([5804336](https://github.com/LucasSantana-Dev/Lucky/commit/5804336301c51bbf6e970e0a6a65eb038e1ba474))


### Bug Fixes

* **backend:** wait out short Discord 429s when listing the bot's servers ([#3553](https://github.com/LucasSantana-Dev/Lucky/issues/3553)) ([3552056](https://github.com/LucasSantana-Dev/Lucky/commit/355205639474d7c72227e0188cddb1f91ec6234f))
* **bot:** keep autoplay going when every source is empty or a skip burst ends the queue ([#3562](https://github.com/LucasSantana-Dev/Lucky/issues/3562)) ([36f4288](https://github.com/LucasSantana-Dev/Lucky/commit/36f428858e09e637a324d791e9e1407e99b07028))
* **bot:** keep music sessions alive through restart and orphan recovery ([#3561](https://github.com/LucasSantana-Dev/Lucky/issues/3561)) ([331b7ee](https://github.com/LucasSantana-Dev/Lucky/commit/331b7ee00f2266766db019eb004254f0e720d14b))
* **bot:** match Japanese titles and keep the song before version suffixes ([#3555](https://github.com/LucasSantana-Dev/Lucky/issues/3555)) ([e21d079](https://github.com/LucasSantana-Dev/Lucky/commit/e21d079031065925813c63a7c6f638fd9efcfd37))
* **bot:** scope every player and voice listener log to its own guild ([#3559](https://github.com/LucasSantana-Dev/Lucky/issues/3559)) ([c13af6b](https://github.com/LucasSantana-Dev/Lucky/commit/c13af6b21b1a78952e67d2b67366caa7dd7b9af6))
* **bot:** turn the recap on in the welcome channel when the play channel is unusable ([#3556](https://github.com/LucasSantana-Dev/Lucky/issues/3556)) ([c3d6742](https://github.com/LucasSantana-Dev/Lucky/commit/c3d674267183697213843515c14f9493b60c2897))
* **music:** rejoin 24/7 channels after a restart even when empty ([#3563](https://github.com/LucasSantana-Dev/Lucky/issues/3563)) ([5e1cf5c](https://github.com/LucasSantana-Dev/Lucky/commit/5e1cf5c5fca1f8e065fcdcb18cfd18cc8e15bbf1))

## [2.100.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.99.0...v2.100.0) (2026-12-05)


### Features

* **admin:** Operations section with live sessions and recent errors ([#3542](https://github.com/LucasSantana-Dev/Lucky/issues/3542)) ([7ceccaf](https://github.com/LucasSantana-Dev/Lucky/commit/7ceccaf3b825b1ef946a240be08e3a6d8b3c2a75))
* **bot:** ask for a top.gg vote as support, thank voters in recap ([#3540](https://github.com/LucasSantana-Dev/Lucky/issues/3540)) ([eab1ffe](https://github.com/LucasSantana-Dev/Lucky/commit/eab1ffe3c2a13cf8e47a8643653fface88602303))
* **bot:** give external servers queue control with /move, /voteskip and /djrole ([#3547](https://github.com/LucasSantana-Dev/Lucky/issues/3547)) ([5173fab](https://github.com/LucasSantana-Dev/Lucky/commit/5173fab90eab30ddd0e26249310fa8f634590cd6))
* **bot:** periodic log of servers and live music sessions ([#3541](https://github.com/LucasSantana-Dev/Lucky/issues/3541)) ([5d4351d](https://github.com/LucasSantana-Dev/Lucky/commit/5d4351d5f537eead3a9799b6132947b83c77612e))
* **bot:** server portrait of the month in the last weekly recap ([#3538](https://github.com/LucasSantana-Dev/Lucky/issues/3538)) ([ff11b6f](https://github.com/LucasSantana-Dev/Lucky/commit/ff11b6f51923451dff4bc690dc5245c33b286884))
* **dashboard:** make queue control visible, show who asked, guard clear ([#3548](https://github.com/LucasSantana-Dev/Lucky/issues/3548)) ([5b6437f](https://github.com/LucasSantana-Dev/Lucky/commit/5b6437ff50601a8111feb0684691de27cc35d883))
* **frontend:** split the admin panel into tabs with one page each ([#3549](https://github.com/LucasSantana-Dev/Lucky/issues/3549)) ([020144c](https://github.com/LucasSantana-Dev/Lucky/commit/020144cf5b0f20a817ce8eb49f08584bb95dc093))
* **ideas:** vote on support server ideas from the weekly recap ([#3545](https://github.com/LucasSantana-Dev/Lucky/issues/3545)) ([5a04c26](https://github.com/LucasSantana-Dev/Lucky/commit/5a04c26daa7da6db660683ba8e30029c26900d6d))
* **profile:** achievements on /portrait and the panel ([#3537](https://github.com/LucasSantana-Dev/Lucky/issues/3537)) ([1c30ac5](https://github.com/LucasSantana-Dev/Lucky/commit/1c30ac58f0b2973fa2e22cf29af8ec3e4f5beb30))


### Bug Fixes

* **backend:** list the bot's servers in the admin panel from the Discord API ([#3544](https://github.com/LucasSantana-Dev/Lucky/issues/3544)) ([b06e7ff](https://github.com/LucasSantana-Dev/Lucky/commit/b06e7ffea50c197af3194b0985652b110e5de408))
* **bot:** bring the music panel to the bottom on every track change ([#3550](https://github.com/LucasSantana-Dev/Lucky/issues/3550)) ([08d2ae4](https://github.com/LucasSantana-Dev/Lucky/commit/08d2ae41abdc0a405bfe06390fd4ae6b4e177fff))
* **bot:** keep the music panel at the bottom of the chat ([#3543](https://github.com/LucasSantana-Dev/Lucky/issues/3543)) ([aa3beb9](https://github.com/LucasSantana-Dev/Lucky/commit/aa3beb9d56048633e13c109308ef49ab9a270540))
* **bot:** stop fan uploads on SoundCloud from playing as the original ([#3552](https://github.com/LucasSantana-Dev/Lucky/issues/3552)) ([b9f83e5](https://github.com/LucasSantana-Dev/Lucky/commit/b9f83e5ca488da37732c918e84e436a8c51b829e))
* hardening de permissões e webhooks ([#3551](https://github.com/LucasSantana-Dev/Lucky/issues/3551)) ([49e7c18](https://github.com/LucasSantana-Dev/Lucky/commit/49e7c18dd8ea6b9c6d601cea3d6627f241fa1724))
* **music:** merge artist spellings in the dashboard rankings ([#3546](https://github.com/LucasSantana-Dev/Lucky/issues/3546)) ([a4c24fd](https://github.com/LucasSantana-Dev/Lucky/commit/a4c24fdf455289663386c8fed7ac7baaa81c073f))

## [2.99.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.98.0...v2.99.0) (2026-12-03)


### Features

* **bot:** /portrait, a music portrait unlocked by a top.gg vote ([#3535](https://github.com/LucasSantana-Dev/Lucky/issues/3535)) ([4c3ca9e](https://github.com/LucasSantana-Dev/Lucky/commit/4c3ca9e7f8f85299c6687331d7461384e55f4779))
* **bot:** offer the server playlist when someone joins voice ([#3534](https://github.com/LucasSantana-Dev/Lucky/issues/3534)) ([9fa7d3f](https://github.com/LucasSantana-Dev/Lucky/commit/9fa7d3f21189596829b8684eaaf223108e62ba7e))
* **panel:** music portrait page with download ([#3536](https://github.com/LucasSantana-Dev/Lucky/issues/3536)) ([b57cd3d](https://github.com/LucasSantana-Dev/Lucky/commit/b57cd3d6d3f47ba6eb754084f37eaa81b4d014fe))
* **recap:** DJs of the week and server milestones ([#3531](https://github.com/LucasSantana-Dev/Lucky/issues/3531)) ([d74aec4](https://github.com/LucasSantana-Dev/Lucky/commit/d74aec45cbb21cefcbabb0097a5709efc17c15e4))


### Bug Fixes

* **render:** bump yanked pin-project-lite ([#3532](https://github.com/LucasSantana-Dev/Lucky/issues/3532)) ([5b1d893](https://github.com/LucasSantana-Dev/Lucky/commit/5b1d89371a117c47902d04d2ef398980aaba4ead))

## [2.98.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.97.1...v2.98.0) (2026-12-03)


### Features

* **bot:** fade between tracks for all servers, /effects fade opts out ([#3521](https://github.com/LucasSantana-Dev/Lucky/issues/3521)) ([916e0c9](https://github.com/LucasSantana-Dev/Lucky/commit/916e0c9648b4034852d718e42fdaf7ec450c7431))
* **frontend:** show the 50-song taste tip in the dashboard ([#3530](https://github.com/LucasSantana-Dev/Lucky/issues/3530)) ([b3353ad](https://github.com/LucasSantana-Dev/Lucky/commit/b3353ad0d3acc4014389f5b8a0b8b51203ea4013))
* **onboarding:** one-time tip on steering autoplay at 50 plays ([#3529](https://github.com/LucasSantana-Dev/Lucky/issues/3529)) ([75cd526](https://github.com/LucasSantana-Dev/Lucky/commit/75cd5261c8cd6806e8fb09d40691b39a29dfa49a))


### Bug Fixes

* **bot:** keep requested tracks ahead of autoplay picks ([#3523](https://github.com/LucasSantana-Dev/Lucky/issues/3523)) ([3eb3669](https://github.com/LucasSantana-Dev/Lucky/commit/3eb3669184c0fc4d9d0ee66626b32b70e20bba60))
* **lastfm:** scrobble catalog artist, title and album instead of upload text ([#3525](https://github.com/LucasSantana-Dev/Lucky/issues/3525)) ([b8b4aa8](https://github.com/LucasSantana-Dev/Lucky/commit/b8b4aa84db04b7fa90e79d0836633eb751b0d81b))
* **logs:** tag stream extraction logs with the guild that asked for it ([#3527](https://github.com/LucasSantana-Dev/Lucky/issues/3527)) ([868dd14](https://github.com/LucasSantana-Dev/Lucky/commit/868dd14d131cdcafc097e7e3ac79df7b1c425484))
* **music:** keep duos, comma names and AC/DC whole in Last.fm and taste ([#3526](https://github.com/LucasSantana-Dev/Lucky/issues/3526)) ([ccc65e3](https://github.com/LucasSantana-Dev/Lucky/commit/ccc65e3af98dcde93d1ce6e4bed4036593aad632))
* **panel:** stop reconnecting the live stream when the session has lapsed ([#3528](https://github.com/LucasSantana-Dev/Lucky/issues/3528)) ([ae8be58](https://github.com/LucasSantana-Dev/Lucky/commit/ae8be588bfa91139af9cc0535e145e11f1743f8f))
* **player:** retry YouTube search without age-gated words ([#3524](https://github.com/LucasSantana-Dev/Lucky/issues/3524)) ([f631cbe](https://github.com/LucasSantana-Dev/Lucky/commit/f631cbe55d909d39d7b2f688371dbcbac41d23de))

## [2.97.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.97.0...v2.97.1) (2026-12-02)


### Bug Fixes

* **bot:** raise node header limit so the youtube extractor activates ([#3508](https://github.com/LucasSantana-Dev/Lucky/issues/3508)) ([3c9ab83](https://github.com/LucasSantana-Dev/Lucky/commit/3c9ab835affd78aa8ce3a790f2f441ed76750c67))
* **player:** recover a requested song whose stream dies at start ([#3519](https://github.com/LucasSantana-Dev/Lucky/issues/3519)) ([008f96c](https://github.com/LucasSantana-Dev/Lucky/commit/008f96c316cf7743ab9a30f0de7b5b8c73135964))

## [2.97.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.96.0...v2.97.0) (2026-12-02)


### Features

* **autoplay:** top up similar songs from the Deezer artist radio ([#3518](https://github.com/LucasSantana-Dev/Lucky/issues/3518)) ([c8ee727](https://github.com/LucasSantana-Dev/Lucky/commit/c8ee727604824fd96156b29fc56f54afdb88c334))
* **player:** like or dislike the playing song from the dashboard ([#3514](https://github.com/LucasSantana-Dev/Lucky/issues/3514)) ([7e6626b](https://github.com/LucasSantana-Dev/Lucky/commit/7e6626b7f4baed868eaa081979db034b16965f27))
* **player:** song DNA line from Genius behind SONG_DNA flag ([#3512](https://github.com/LucasSantana-Dev/Lucky/issues/3512)) ([d4fe868](https://github.com/LucasSantana-Dev/Lucky/commit/d4fe86893c0d5e558911af4378828d702da850ca))
* **spotify:** cache catalog answers in Redis and share identical requests ([#3517](https://github.com/LucasSantana-Dev/Lucky/issues/3517)) ([38ae240](https://github.com/LucasSantana-Dev/Lucky/commit/38ae2408a464cc7015344bae42033a20ba173960))


### Bug Fixes

* **autoplay:** cap one artist at 70% of the recent window ([#3510](https://github.com/LucasSantana-Dev/Lucky/issues/3510)) ([f27a2cc](https://github.com/LucasSantana-Dev/Lucky/commit/f27a2cc1e3ce353276adab46dd9263fccc25be21))
* **autoplay:** keep only the Last.fm hit by the named artist ([#3515](https://github.com/LucasSantana-Dev/Lucky/issues/3515)) ([8605512](https://github.com/LucasSantana-Dev/Lucky/commit/86055123b0d27b394820bdd58662d3f9c749202e))
* **autoplay:** skip live and acoustic takes unless the seed is one ([#3513](https://github.com/LucasSantana-Dev/Lucky/issues/3513)) ([b5354b5](https://github.com/LucasSantana-Dev/Lucky/commit/b5354b5f3fe9ba3c095b646c8492b327c4a7e1a3))
* **autoplay:** spend at most 3 Spotify searches per refill ([#3516](https://github.com/LucasSantana-Dev/Lucky/issues/3516)) ([fb73318](https://github.com/LucasSantana-Dev/Lucky/commit/fb7331894188a35a2877ad1ae8da7cf2819535a2))

## [2.96.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.95.0...v2.96.0) (2026-12-01)


### Features

* **autoplay:** show a readable reason why each autoplay pick played ([#3499](https://github.com/LucasSantana-Dev/Lucky/issues/3499)) ([697af8a](https://github.com/LucasSantana-Dev/Lucky/commit/697af8a976d74bbfa2d3ebb7e9bed97820be1f84))
* **site:** make the dashboard easy to find ([#3504](https://github.com/LucasSantana-Dev/Lucky/issues/3504)) ([f8fecea](https://github.com/LucasSantana-Dev/Lucky/commit/f8feceaed94134672f661ea033676ebd5c637571))
* **taste:** follow the Spotify top artists and playlists of the call ([#3502](https://github.com/LucasSantana-Dev/Lucky/issues/3502)) ([def336a](https://github.com/LucasSantana-Dev/Lucky/commit/def336ad57235546c272632e9151678c3b18613b))


### Bug Fixes

* **lastfm:** scrobble for every linked listener and stop hammering a refused key ([#3505](https://github.com/LucasSantana-Dev/Lucky/issues/3505)) ([5274e36](https://github.com/LucasSantana-Dev/Lucky/commit/5274e36df9f2ccdca5841ae66ea6a894c4b97917))
* **spotify:** hide the Spotify integration while its flag is off ([#3506](https://github.com/LucasSantana-Dev/Lucky/issues/3506)) ([393f8c8](https://github.com/LucasSantana-Dev/Lucky/commit/393f8c86e082ae79598b4fabd0c08ebae6de807a))

## [2.95.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.94.0...v2.95.0) (2026-11-30)


### Features

* **autoplay:** search the call's taste artists when the seed runs short ([#3495](https://github.com/LucasSantana-Dev/Lucky/issues/3495)) ([25615c8](https://github.com/LucasSantana-Dev/Lucky/commit/25615c8404a85177f220f05179da7611e8ad906d))
* **dashboard:** open the overview on music, moderation below ([#3493](https://github.com/LucasSantana-Dev/Lucky/issues/3493)) ([6d52bcb](https://github.com/LucasSantana-Dev/Lucky/commit/6d52bcb30069435d4c5b92d9f48148e0a66a4851))
* **player:** offer to continue the queue after everyone leaves the channel ([#3492](https://github.com/LucasSantana-Dev/Lucky/issues/3492)) ([916d0ed](https://github.com/LucasSantana-Dev/Lucky/commit/916d0ed04a7a3b33a94ae0f1ddeb208d3a352b22))
* **player:** tell listeners when a new version is rolling out ([#3488](https://github.com/LucasSantana-Dev/Lucky/issues/3488)) ([da14045](https://github.com/LucasSantana-Dev/Lucky/commit/da1404519b3944dbefc719f56dd2b995223e32be))
* **play:** suggest songs while typing the /play query ([#3490](https://github.com/LucasSantana-Dev/Lucky/issues/3490)) ([57d23a1](https://github.com/LucasSantana-Dev/Lucky/commit/57d23a18fff667874eb0628eb65ae246de142d29))
* **taste:** /taste command to see and tune music taste from Discord ([#3497](https://github.com/LucasSantana-Dev/Lucky/issues/3497)) ([e3b9d5f](https://github.com/LucasSantana-Dev/Lucky/commit/e3b9d5f0322a23ace903a3bdb0d860784890c3d6))
* **taste:** offer More of / Less of the artist after a thumbs vote ([#3498](https://github.com/LucasSantana-Dev/Lucky/issues/3498)) ([5dd7ecb](https://github.com/LucasSantana-Dev/Lucky/commit/5dd7ecb7405242ea27e82030dd9afafb3049dc53))


### Bug Fixes

* **dashboard:** keep the live player connected instead of looping on 429 ([#3491](https://github.com/LucasSantana-Dev/Lucky/issues/3491)) ([6d89be9](https://github.com/LucasSantana-Dev/Lucky/commit/6d89be9ce06f7dafba0bb71d939c12c35af1d3a2))
* **dashboard:** retry artist suggestions before showing an error ([#3494](https://github.com/LucasSantana-Dev/Lucky/issues/3494)) ([90a3180](https://github.com/LucasSantana-Dev/Lucky/commit/90a3180d36161facbe3c5c5830bdbb927832e9f0))
* **spotify:** one gate for every Spotify call in the bot and the backend ([#3496](https://github.com/LucasSantana-Dev/Lucky/issues/3496)) ([f191e1e](https://github.com/LucasSantana-Dev/Lucky/commit/f191e1ee9efa9221d9a251e9654eb86065a57433))

## [2.94.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.93.0...v2.94.0) (2026-11-30)


### Features

* **i18n:** translate the friendly error texts users see ([#3484](https://github.com/LucasSantana-Dev/Lucky/issues/3484)) ([440b32e](https://github.com/LucasSantana-Dev/Lucky/commit/440b32e5f4839f4bbde274f4f1a0cb22876c5b3b))


### Bug Fixes

* **player:** stop audio stutter at track starts from CPU contention ([#3486](https://github.com/LucasSantana-Dev/Lucky/issues/3486)) ([37073f1](https://github.com/LucasSantana-Dev/Lucky/commit/37073f1fce65f8c876db57268c8b5db73a46d578))


### Performance Improvements

* **player:** search YouTube through youtubei before spawning yt-dlp ([#3487](https://github.com/LucasSantana-Dev/Lucky/issues/3487)) ([0f54874](https://github.com/LucasSantana-Dev/Lucky/commit/0f5487425abc16bbb70e99f22791aaf83d501805))

## [2.93.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.92.0...v2.93.0) (2026-11-30)


### Features

* **i18n:** translate the bot's buttons, menus and their replies ([#3483](https://github.com/LucasSantana-Dev/Lucky/issues/3483)) ([3d1532d](https://github.com/LucasSantana-Dev/Lucky/commit/3d1532db77e3ea9395f2a67efa64e074ca413884))
* **recap:** post the weekly recap at the hour each server listens ([#3478](https://github.com/LucasSantana-Dev/Lucky/issues/3478)) ([cd23083](https://github.com/LucasSantana-Dev/Lucky/commit/cd2308381dbe7d1d40fce645995f2873f3296a92))
* **recap:** remind a guild that tried a few songs and went silent ([#3477](https://github.com/LucasSantana-Dev/Lucky/issues/3477)) ([015654e](https://github.com/LucasSantana-Dev/Lucky/commit/015654ea5591b111fa2d37e0c146d73c508cd492))
* **recap:** store recap deliveries per guild to measure who comes back ([#3481](https://github.com/LucasSantana-Dev/Lucky/issues/3481)) ([8c91b0e](https://github.com/LucasSantana-Dev/Lucky/commit/8c91b0e91d36ef30b972b3d1345276e0af792b27))
* **support:** ask-for-help button in the help channel ([#3482](https://github.com/LucasSantana-Dev/Lucky/issues/3482)) ([05fc8f6](https://github.com/LucasSantana-Dev/Lucky/commit/05fc8f66dabc0becf1ae582d1253bc20597084ad))


### Bug Fixes

* **autoplay:** stop the replay loop that drove a J-pop server away ([#3479](https://github.com/LucasSantana-Dev/Lucky/issues/3479)) ([74d5062](https://github.com/LucasSantana-Dev/Lucky/commit/74d50622586bc146bdc2abfc5a0f89939a561293))

## [2.92.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.91.0...v2.92.0) (2026-11-30)


### Features

* **bot:** product updates channel that other servers can follow ([#3472](https://github.com/LucasSantana-Dev/Lucky/issues/3472)) ([4455b4b](https://github.com/LucasSantana-Dev/Lucky/commit/4455b4be32403741b739216b010e43aaaa7b6204))
* **recap:** one-week news line pointing to the new dashboard ([#3471](https://github.com/LucasSantana-Dev/Lucky/issues/3471)) ([7df1255](https://github.com/LucasSantana-Dev/Lucky/commit/7df1255f49bfae8b0f3d939bbb3e4f50b109c543))
* **support:** follow updates button lands on the announcements channel ([#3474](https://github.com/LucasSantana-Dev/Lucky/issues/3474)) ([f0be6ff](https://github.com/LucasSantana-Dev/Lucky/commit/f0be6ff7708944fd5ded4ac351b5496e73585213))


### Bug Fixes

* **bot:** redraw an old now-playing panel without repeating Loop and Shuffle ([#3476](https://github.com/LucasSantana-Dev/Lucky/issues/3476)) ([2cbbf56](https://github.com/LucasSantana-Dev/Lucky/commit/2cbbf569450c10f98b95712fa03d6b24a01b8509))
* **dashboard:** import a playlist with nothing playing and show refused commands as errors ([#3475](https://github.com/LucasSantana-Dev/Lucky/issues/3475)) ([2bd5cbf](https://github.com/LucasSantana-Dev/Lucky/commit/2bd5cbf922eb56a29eb8b0b7d7eca2f1838c8be5))

## [2.91.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.90.0...v2.91.0) (2026-11-30)


### Features

* **dashboard:** turn 24/7 and the weekly recap on from the week page ([#3468](https://github.com/LucasSantana-Dev/Lucky/issues/3468)) ([74ad5dd](https://github.com/LucasSantana-Dev/Lucky/commit/74ad5ddffeb17f8c9dacf0d4e36981a8c567a199))
* **frontend:** show artist photos in the top artists rankings ([#3469](https://github.com/LucasSantana-Dev/Lucky/issues/3469)) ([b39f637](https://github.com/LucasSantana-Dev/Lucky/commit/b39f6372434bb8b27952a1484215211bc363abe7))
* **music:** play a search suggestion now, skipping the current song ([#3465](https://github.com/LucasSantana-Dev/Lucky/issues/3465)) ([aacc51d](https://github.com/LucasSantana-Dev/Lucky/commit/aacc51d2a746fb6548e13049fa14bc84d605b3c8))


### Bug Fixes

* **artists:** fast music taste page and similar artists on like ([#3470](https://github.com/LucasSantana-Dev/Lucky/issues/3470)) ([af62299](https://github.com/LucasSantana-Dev/Lucky/commit/af622990ac14d37da095968b22a2ae2ed96b56d2))
* **deps:** bump @hookform/resolvers from 5.9.1 to 7.0.6 ([#3390](https://github.com/LucasSantana-Dev/Lucky/issues/3390)) ([53ab77c](https://github.com/LucasSantana-Dev/Lucky/commit/53ab77ce2effe5df6e33a2d9d7fcbc13f67d934d))

## [2.90.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.89.0...v2.90.0) (2026-11-29)


### Features

* **frontend:** brand buttons for discord, twitch and linked states ([#3448](https://github.com/LucasSantana-Dev/Lucky/issues/3448)) ([ca3920e](https://github.com/LucasSantana-Dev/Lucky/commit/ca3920ee30f8ae7a7567217528362599727dcef1))
* **frontend:** suggest songs while typing in Search & Play and the header search ([#3456](https://github.com/LucasSantana-Dev/Lucky/issues/3456)) ([25cadd9](https://github.com/LucasSantana-Dev/Lucky/commit/25cadd95370161ff18eaef333e8cee5cfd784cc4))
* **frontend:** track covers and lighter music pages ([#3455](https://github.com/LucasSantana-Dev/Lucky/issues/3455)) ([1f265fa](https://github.com/LucasSantana-Dev/Lucky/commit/1f265fac59fc0e2bfebdf510a42423fda915a17a))
* **frontend:** use spotify, last.fm and twitch brand marks and colors ([#3446](https://github.com/LucasSantana-Dev/Lucky/issues/3446)) ([a0b1246](https://github.com/LucasSantana-Dev/Lucky/commit/a0b12466f66623124d7e79dd67560998c7f295ce))
* readable autoplay labels, capitalized names and real artist photos ([#3457](https://github.com/LucasSantana-Dev/Lucky/issues/3457)) ([2972172](https://github.com/LucasSantana-Dev/Lucky/commit/2972172f9f92eb39a89da80c84d7ac0985acfd6e))
* **support:** show feedback and help channel messages in the support inbox ([#3451](https://github.com/LucasSantana-Dev/Lucky/issues/3451)) ([7aed375](https://github.com/LucasSantana-Dev/Lucky/commit/7aed3759998d9b96e8af8c7a3764e477b6658817))


### Bug Fixes

* **artists:** merge duplicates, real photos and history-based Discover ([#3458](https://github.com/LucasSantana-Dev/Lucky/issues/3458)) ([ff3a6c7](https://github.com/LucasSantana-Dev/Lucky/commit/ff3a6c7444b666c52dd34bf8e644443c2d51ab03))
* **backend:** open the music stream right away for idle guilds ([#3454](https://github.com/LucasSantana-Dev/Lucky/issues/3454)) ([d812047](https://github.com/LucasSantana-Dev/Lucky/commit/d81204730c80a49ae22f84add7a8278eb4b703ef))
* **bot:** dashboard play joins the requester's voice channel ([#3453](https://github.com/LucasSantana-Dev/Lucky/issues/3453)) ([7defcae](https://github.com/LucasSantana-Dev/Lucky/commit/7defcaeeafca7e159afeb2fa3a17856c9fc6c917))
* **forums:** answer a missing forum thread with null instead of 404 ([#3463](https://github.com/LucasSantana-Dev/Lucky/issues/3463)) ([8c9eaa1](https://github.com/LucasSantana-Dev/Lucky/commit/8c9eaa1584fe39aea38d6c4814dd10f93915038b))
* **frontend:** each dashboard page opens at its top ([#3450](https://github.com/LucasSantana-Dev/Lucky/issues/3450)) ([bab41b7](https://github.com/LucasSantana-Dev/Lucky/commit/bab41b7bbd21ea15917741f254b9af6f75c1ee8e))
* **frontend:** keep the tab title in sync with the current page ([#3459](https://github.com/LucasSantana-Dev/Lucky/issues/3459)) ([b356ec6](https://github.com/LucasSantana-Dev/Lucky/commit/b356ec633cbdee955b79d95c27f25113ba1a50c6))
* **frontend:** translate the dashboard text that was fixed in English ([#3462](https://github.com/LucasSantana-Dev/Lucky/issues/3462)) ([883ea3f](https://github.com/LucasSantana-Dev/Lucky/commit/883ea3ffb2d8ec88fe8e9fa53d77c3fae697ad67))
* **history:** show member nicknames instead of user ids ([#3445](https://github.com/LucasSantana-Dev/Lucky/issues/3445)) ([bde9abb](https://github.com/LucasSantana-Dev/Lucky/commit/bde9abb316f41eed05e1367d54899442372fbb84))
* **lyrics:** find lyrics by title alone and show a miss as not found ([#3452](https://github.com/LucasSantana-Dev/Lucky/issues/3452)) ([20384c9](https://github.com/LucasSantana-Dev/Lucky/commit/20384c932ec18d5844839e0a5a50a4acbdbe48c8))

## [2.89.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.88.0...v2.89.0) (2026-11-29)


### Features

* **bot:** log where each command's time goes ([#3444](https://github.com/LucasSantana-Dev/Lucky/issues/3444)) ([333c19e](https://github.com/LucasSantana-Dev/Lucky/commit/333c19e81df31d0a9e7aa7ea9caeac8bbfa26eb3))
* **deploy:** restart the bot between songs instead of waiting for empty rooms ([#3440](https://github.com/LucasSantana-Dev/Lucky/issues/3440)) ([7640c26](https://github.com/LucasSantana-Dev/Lucky/commit/7640c261f7592272c8b9b407777f7f431a937290))
* **frontend:** dashboard in Spanish ([#3443](https://github.com/LucasSantana-Dev/Lucky/issues/3443)) ([0251e1c](https://github.com/LucasSantana-Dev/Lucky/commit/0251e1c95ec1171920e0fe71ad35f739796255c9))
* **frontend:** dashboard opens as a web player ([#3437](https://github.com/LucasSantana-Dev/Lucky/issues/3437)) ([6138455](https://github.com/LucasSantana-Dev/Lucky/commit/6138455d59362bff7bba2ffd480e8faaf00c8116))
* **frontend:** player escuro palette and music-first landing ([#3436](https://github.com/LucasSantana-Dev/Lucky/issues/3436)) ([8ad6b5d](https://github.com/LucasSantana-Dev/Lucky/commit/8ad6b5d27263ac134d32baeb6802566b0a18c0a8))
* **frontend:** this week page gets a cover mosaic, comparisons and a listening clock ([#3441](https://github.com/LucasSantana-Dev/Lucky/issues/3441)) ([f37d775](https://github.com/LucasSantana-Dev/Lucky/commit/f37d775b097e9de73f72e4bb5c433d5dbe1c8062))
* **frontend:** this week page with the weekly recap and 24/7 ([#3439](https://github.com/LucasSantana-Dev/Lucky/issues/3439)) ([9698ce4](https://github.com/LucasSantana-Dev/Lucky/commit/9698ce4245fa3436bb3c2aa8cac9ea4ec466dfc4))


### Bug Fixes

* **deploy:** give the webhook enough memory to run docker compose ([#3434](https://github.com/LucasSantana-Dev/Lucky/issues/3434)) ([4b89606](https://github.com/LucasSantana-Dev/Lucky/commit/4b89606c873ce1c2150629698dad85ecf391e202))
* **player:** start the next song's yt-dlp before the current one ends ([#3442](https://github.com/LucasSantana-Dev/Lucky/issues/3442)) ([2e54eff](https://github.com/LucasSantana-Dev/Lucky/commit/2e54effd8beb8e8aeebd0632d3fdb83b61ecf7a0))

## [2.88.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.87.0...v2.88.0) (2026-11-29)


### Features

* **bot:** add a now option to /play that skips the current song ([#3426](https://github.com/LucasSantana-Dev/Lucky/issues/3426)) ([05bf559](https://github.com/LucasSantana-Dev/Lucky/commit/05bf5598eee84982d317ee7800a1b4bb7767f751))


### Bug Fixes

* **autoplay:** stop autoplay from feeding on its own picks ([#3433](https://github.com/LucasSantana-Dev/Lucky/issues/3433)) ([31cdfef](https://github.com/LucasSantana-Dev/Lucky/commit/31cdfef442583e7580ff0916eb450bf86abae808))

## [2.87.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.86.0...v2.87.0) (2026-11-29)


### Features

* **bot:** point members outside voice at a channel they can join ([#3421](https://github.com/LucasSantana-Dev/Lucky/issues/3421)) ([5dac247](https://github.com/LucasSantana-Dev/Lucky/commit/5dac247d91c06617d6c0a0f967186a1e35d3ad03))
* **bot:** start a refused /play once the member joins voice ([#3422](https://github.com/LucasSantana-Dev/Lucky/issues/3422)) ([725dad4](https://github.com/LucasSantana-Dev/Lucky/commit/725dad4f8f61a5a6eac3912a5215775e1c2bf4d3))


### Bug Fixes

* **bot:** recover a queue stuck when the voice channel never connects ([#3425](https://github.com/LucasSantana-Dev/Lucky/issues/3425)) ([74953f4](https://github.com/LucasSantana-Dev/Lucky/commit/74953f4c928138adbbe770177594e4356be12bca))

## [2.86.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.85.0...v2.86.0) (2026-11-29)


### Features

* **bot:** compare the weekly recap with last week and add /recap preview and status ([#3418](https://github.com/LucasSantana-Dev/Lucky/issues/3418)) ([fb5391c](https://github.com/LucasSantana-Dev/Lucky/commit/fb5391c29bf88fd05bc5f5352349a05bcf9f7845))
* **bot:** log server and user locales on commands and joins ([#3414](https://github.com/LucasSantana-Dev/Lucky/issues/3414)) ([3660450](https://github.com/LucasSantana-Dev/Lucky/commit/3660450b99a46c4576139ad548012146ce01c659))
* **bot:** reply in Portuguese and Spanish on 13 more public commands ([#3417](https://github.com/LucasSantana-Dev/Lucky/issues/3417)) ([00a06d0](https://github.com/LucasSantana-Dev/Lucky/commit/00a06d0f6c487ac788dc9f1da11b41791500b1aa))
* **bot:** reply in Portuguese and Spanish on every /autoplay subcommand ([#3420](https://github.com/LucasSantana-Dev/Lucky/issues/3420)) ([e40b365](https://github.com/LucasSantana-Dev/Lucky/commit/e40b365ece1ef63d31767ee37cb00ec12690dac5))
* **bot:** show the command picker in Portuguese and Spanish ([#3415](https://github.com/LucasSantana-Dev/Lucky/issues/3415)) ([6f135df](https://github.com/LucasSantana-Dev/Lucky/commit/6f135dfdad5edfff8d40fbdfa0c41d738e17465b))
* **bot:** translate /recap preview and status in the command picker ([#3419](https://github.com/LucasSantana-Dev/Lucky/issues/3419)) ([76d67ca](https://github.com/LucasSantana-Dev/Lucky/commit/76d67ca8f0a1ca2de5327bc635f61dcaf8e52ca0))

## [2.85.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.84.0...v2.85.0) (2026-11-29)


### Features

* **bot:** show the yearly retrospective as Wrapped-style cards from December 13 ([#3412](https://github.com/LucasSantana-Dev/Lucky/issues/3412)) ([3fd6af3](https://github.com/LucasSantana-Dev/Lucky/commit/3fd6af31480fa3aa3b17d53ea17a01a2d514a848))


### Bug Fixes

* **bot:** rank the yearly retrospective by songs members asked for, not autoplay picks ([#3411](https://github.com/LucasSantana-Dev/Lucky/issues/3411)) ([707ea88](https://github.com/LucasSantana-Dev/Lucky/commit/707ea88aecd6f1022d966bdd814829fa29024610))

## [2.84.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.83.0...v2.84.0) (2026-11-29)


### Features

* **bot:** post a yearly retrospective, Lucky em 2026, to every recap channel in December ([#3409](https://github.com/LucasSantana-Dev/Lucky/issues/3409)) ([61d6d0b](https://github.com/LucasSantana-Dev/Lucky/commit/61d6d0be550c8039765816f2113923a7befa0402))

## [2.83.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.82.0...v2.83.0) (2026-11-29)


### Features

* **bot:** keep the now-playing panel current, in reach and easy to use ([#3408](https://github.com/LucasSantana-Dev/Lucky/issues/3408)) ([3d5a8db](https://github.com/LucasSantana-Dev/Lucky/commit/3d5a8db3efdb530f33ea5e9c984cd52ecfa70de6))


### Bug Fixes

* **bot:** keep the transition fade from muting the track ([#3406](https://github.com/LucasSantana-Dev/Lucky/issues/3406)) ([f364cd8](https://github.com/LucasSantana-Dev/Lucky/commit/f364cd802bf113e9406c7ae5e9e05b0dade89dcd))

## [2.82.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.81.0...v2.82.0) (2026-11-28)


### Features

* **bot:** prototype fade-in and fade-out between tracks for listed guilds ([#3404](https://github.com/LucasSantana-Dev/Lucky/issues/3404)) ([676162c](https://github.com/LucasSantana-Dev/Lucky/commit/676162cbb88dadd9d8affde41e310d3086be2b99))
* **recap:** keep each finished week for a yearly retrospective ([#3403](https://github.com/LucasSantana-Dev/Lucky/issues/3403)) ([1df3a62](https://github.com/LucasSantana-Dev/Lucky/commit/1df3a62ed77b4026ec0463f9c0de4a3a9eab30fa))

## [2.81.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.80.0...v2.81.0) (2026-11-28)


### Features

* **bot:** add /control to bring the player panel to the current channel ([#3401](https://github.com/LucasSantana-Dev/Lucky/issues/3401)) ([eb96437](https://github.com/LucasSantana-Dev/Lucky/commit/eb96437bdba155ab32719dbff6d77f560e838671))


### Bug Fixes

* **bot:** count /search as music use for the admin feedback prompt ([#3399](https://github.com/LucasSantana-Dev/Lucky/issues/3399)) ([02f4f15](https://github.com/LucasSantana-Dev/Lucky/commit/02f4f15f133485575388ab5978580d78a29a96ee))
* **recap:** add up the uploads of one song before ranking ([#3402](https://github.com/LucasSantana-Dev/Lucky/issues/3402)) ([06da5ba](https://github.com/LucasSantana-Dev/Lucky/commit/06da5ba9b9ee9c25c01d47a70c5047a326fc270d))

## [2.80.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.79.0...v2.80.0) (2026-11-28)


### Features

* **bot:** tell /247 users how to start when nothing plays ([#3397](https://github.com/LucasSantana-Dev/Lucky/issues/3397)) ([1083fae](https://github.com/LucasSantana-Dev/Lucky/commit/1083fae69819a401639a137f6785b8916f20ef9f))
* **recap:** post one comeback card after a quiet week ([#3372](https://github.com/LucasSantana-Dev/Lucky/issues/3372)) ([03f3be4](https://github.com/LucasSantana-Dev/Lucky/commit/03f3be4272d9bc5f65515c131e5e0d0f286300fc))


### Bug Fixes

* **bot:** tag player event logs with their own guild ([#3396](https://github.com/LucasSantana-Dev/Lucky/issues/3396)) ([d19b568](https://github.com/LucasSantana-Dev/Lucky/commit/d19b5685b38c3ad3e45bdf4fa7f2d69c20995ca0))

## [2.79.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.78.1...v2.79.0) (2026-11-28)


### Features

* **bot:** tell feedback authors when the fix for their report ships ([#3392](https://github.com/LucasSantana-Dev/Lucky/issues/3392)) ([84204f9](https://github.com/LucasSantana-Dev/Lucky/commit/84204f946c3d67ea24b9357abdd9d7a24ea85161))


### Bug Fixes

* **bot:** stop /nowplaying and /queue breaking on a track with no title ([#3391](https://github.com/LucasSantana-Dev/Lucky/issues/3391)) ([57beb4f](https://github.com/LucasSantana-Dev/Lucky/commit/57beb4f6e6f5bec2222fd12a898f7788b19a3963))
* **bot:** stop a yt-dlp child whose stream stalls before it fills the container ([#3394](https://github.com/LucasSantana-Dev/Lucky/issues/3394)) ([aa1e613](https://github.com/LucasSantana-Dev/Lucky/commit/aa1e6135a4362e91ca0c727c845457a84209db4e))
* **bot:** stop yt-dlp when a skip kills the transcoder it feeds ([#3395](https://github.com/LucasSantana-Dev/Lucky/issues/3395)) ([3315884](https://github.com/LucasSantana-Dev/Lucky/commit/331588419ad38998fa42fa3cbcf118186393ab01))

## [2.78.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.78.0...v2.78.1) (2026-11-27)


### Bug Fixes

* **bot:** fix /nowplaying avatar crash and add /remove and /clear to the picker ([#3386](https://github.com/LucasSantana-Dev/Lucky/issues/3386)) ([1edb3c9](https://github.com/LucasSantana-Dev/Lucky/commit/1edb3c9c67f7c8b91f710da1e56132ed4bb96732))
* **bot:** tell the channel when the bot joins voice and cannot be heard ([#3384](https://github.com/LucasSantana-Dev/Lucky/issues/3384)) ([16f8118](https://github.com/LucasSantana-Dev/Lucky/commit/16f81184d3ae2ee63ae9139bcb0b691f64b34473))
* **support:** replace the support server invite that went invalid ([#3383](https://github.com/LucasSantana-Dev/Lucky/issues/3383)) ([e49bb62](https://github.com/LucasSantana-Dev/Lucky/commit/e49bb624faabdb36d18d4c54e41cc8e735326f30))

## [2.78.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.77.0...v2.78.0) (2026-11-26)


### Features

* **observability:** log how sessions end and add the monetization trigger panels ([#3380](https://github.com/LucasSantana-Dev/Lucky/issues/3380)) ([886b427](https://github.com/LucasSantana-Dev/Lucky/commit/886b4270de9fa44e6b921283c5c1668a27753bea))

## [2.77.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.76.0...v2.77.0) (2026-11-26)


### Features

* **bot:** add /forward, /rewind and /removedupes ([#3379](https://github.com/LucasSantana-Dev/Lucky/issues/3379)) ([2b43317](https://github.com/LucasSantana-Dev/Lucky/commit/2b43317960cb6a668bfe888701f75aac05adc8de))
* **bot:** add /like and /liked and show them in the hosted picker ([#3378](https://github.com/LucasSantana-Dev/Lucky/issues/3378)) ([785934a](https://github.com/LucasSantana-Dev/Lucky/commit/785934a48993745841d2e25495564a26d54b908c))
* **bot:** add /search to pick which result to play ([#3376](https://github.com/LucasSantana-Dev/Lucky/issues/3376)) ([dbc0b77](https://github.com/LucasSantana-Dev/Lucky/commit/dbc0b77fefd7b4b94d8f2ed648553c1f4a8cb77f))
* **growth:** add a feedback button to the weekly recap ([#3369](https://github.com/LucasSantana-Dev/Lucky/issues/3369)) ([2c0d18d](https://github.com/LucasSantana-Dev/Lucky/commit/2c0d18dd8707817dca2e11ad65ced1e56ca63d78))
* **growth:** ask server admins what is missing after a music command ([#3375](https://github.com/LucasSantana-Dev/Lucky/issues/3375)) ([74021ee](https://github.com/LucasSantana-Dev/Lucky/commit/74021ee8e6e211d05e6a325df8e93fc0ac549da8))
* **observability:** add a per-server adoption table and exclude the operator's servers ([#3370](https://github.com/LucasSantana-Dev/Lucky/issues/3370)) ([7364822](https://github.com/LucasSantana-Dev/Lucky/commit/7364822088af618ee9d50f192a6fb37b0049144d))
* **onboarding:** lead the welcome message with how to start playing ([#3371](https://github.com/LucasSantana-Dev/Lucky/issues/3371)) ([720d77f](https://github.com/LucasSantana-Dev/Lucky/commit/720d77f0bbecbd6bc7156acb90df338736853290))
* **onboarding:** remind a guild once when it has not played after a day ([#3374](https://github.com/LucasSantana-Dev/Lucky/issues/3374)) ([8063b2c](https://github.com/LucasSantana-Dev/Lucky/commit/8063b2c3ab96d01683e2b1e43feec22d22de9428))

## [2.76.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.75.2...v2.76.0) (2026-11-26)


### Features

* **growth:** add a top.gg vote link to the weekly recap ([#3367](https://github.com/LucasSantana-Dev/Lucky/issues/3367)) ([c51120d](https://github.com/LucasSantana-Dev/Lucky/commit/c51120ddb1509b6b685cad717e988f05615dc394))
* **growth:** add tracked invite links to the weekly recap and /help ([#3364](https://github.com/LucasSantana-Dev/Lucky/issues/3364)) ([a5210de](https://github.com/LucasSantana-Dev/Lucky/commit/a5210de4fa63e297d95480d7ef496db14ac0ea38))
* **growth:** record guilds added from the dashboard as a join source ([#3368](https://github.com/LucasSantana-Dev/Lucky/issues/3368)) ([fb32e7d](https://github.com/LucasSantana-Dev/Lucky/commit/fb32e7dfc45208238afb2c96dc99ca5b5b860357))
* **music:** add /247 to keep Lucky in the voice channel ([#3365](https://github.com/LucasSantana-Dev/Lucky/issues/3365)) ([62fdd32](https://github.com/LucasSantana-Dev/Lucky/commit/62fdd32f0a91dcc888950b0752f6fd133df91922))


### Bug Fixes

* **autoplay:** search the artist off spotify while it is blocked ([#3362](https://github.com/LucasSantana-Dev/Lucky/issues/3362)) ([9f2554a](https://github.com/LucasSantana-Dev/Lucky/commit/9f2554a0d45ef05c70ff2c2aa5c73647c743bb44))
* **deps:** bump EmbarkStudios/cargo-deny-action from 2.1.1 to 2.1.2 in the minor-patch group ([#3355](https://github.com/LucasSantana-Dev/Lucky/issues/3355)) ([269b9f4](https://github.com/LucasSantana-Dev/Lucky/commit/269b9f446fd3c9613b1584d43af1cd1cb0d525a1))
* **deps:** bump i18next from 26.4.5 to 27.1.1 ([#3357](https://github.com/LucasSantana-Dev/Lucky/issues/3357)) ([c570d8d](https://github.com/LucasSantana-Dev/Lucky/commit/c570d8dce205714dd3da16239c32c3a508123998))
* **infra:** reload webhook hooks after each deploy sync ([#3361](https://github.com/LucasSantana-Dev/Lucky/issues/3361)) ([1b693af](https://github.com/LucasSantana-Dev/Lucky/commit/1b693af32a4a9201dae0da10e873d87e32e23f78))
* **onboarding:** seed the station with a song, not an hour-long mix ([#3366](https://github.com/LucasSantana-Dev/Lucky/issues/3366)) ([dc436a7](https://github.com/LucasSantana-Dev/Lucky/commit/dc436a757742fdcf9b27032a51e2cadd972524a7))

## [2.75.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.75.1...v2.75.2) (2026-11-26)


### Bug Fixes

* **deps:** pin @snazzah/davey to 0.1.12 so voice audio is audible again ([#3353](https://github.com/LucasSantana-Dev/Lucky/issues/3353)) ([54f2595](https://github.com/LucasSantana-Dev/Lucky/commit/54f25951e236d2bbc42cd6516cc436cac919e1f6))

## [2.75.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.75.0...v2.75.1) (2026-11-25)


### Bug Fixes

* **backend:** guard role-groups with the automation module ([#3350](https://github.com/LucasSantana-Dev/Lucky/issues/3350)) ([6cd47ed](https://github.com/LucasSantana-Dev/Lucky/commit/6cd47ed887d4d00f9537227b1daa116601b0fd5e)), closes [#2453](https://github.com/LucasSantana-Dev/Lucky/issues/2453)
* **bot:** pin the youtubei worker path so botguard stops crashing the bot ([#3352](https://github.com/LucasSantana-Dev/Lucky/issues/3352)) ([611153e](https://github.com/LucasSantana-Dev/Lucky/commit/611153e60fd33bdb63141f856c888d2d9660efca))

## [2.75.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.74.0...v2.75.0) (2026-11-25)


### Features

* **bot:** expand spotify share links and route spotify artist links ([#3328](https://github.com/LucasSantana-Dev/Lucky/issues/3328)) ([ab0376c](https://github.com/LucasSantana-Dev/Lucky/commit/ab0376c23c66e225a33abe475f082bcf828205ac))


### Bug Fixes

* **backend,bot:** only post notifications to channels in the same server ([#3291](https://github.com/LucasSantana-Dev/Lucky/issues/3291)) ([7db2241](https://github.com/LucasSantana-Dev/Lucky/commit/7db22417494566dbf5ef718b0d76627805aa5583))
* **backend:** bound support report fields and verify image bytes ([#3301](https://github.com/LucasSantana-Dev/Lucky/issues/3301)) ([1298eb8](https://github.com/LucasSantana-Dev/Lucky/commit/1298eb8ed8e26b9d38396e277e091f33a7b97678))
* **backend:** drop the oauth code prefix from the callback log ([#3305](https://github.com/LucasSantana-Dev/Lucky/issues/3305)) ([d9481ec](https://github.com/LucasSantana-Dev/Lucky/commit/d9481ecc0139d68b0de0d59c3d6d042fb94c3141))
* **backend:** encrypt stored oauth tokens and write sessions atomically ([#3304](https://github.com/LucasSantana-Dev/Lucky/issues/3304)) ([31adaae](https://github.com/LucasSantana-Dev/Lucky/commit/31adaae57430d18b491f01cf87c5c4060a68252c))
* **backend:** make logout a post and stop parsing form bodies ([#3287](https://github.com/LucasSantana-Dev/Lucky/issues/3287)) ([b590a61](https://github.com/LucasSantana-Dev/Lucky/commit/b590a6198ed8b9a46bfa9fedf03041cf33deea0d))
* **backend:** scope auto message edit, toggle and delete to the guild ([#3306](https://github.com/LucasSantana-Dev/Lucky/issues/3306)) ([31d911a](https://github.com/LucasSantana-Dev/Lucky/commit/31d911a7c42af73e62a98f85ddbf646affe2a102))
* **backend:** scope service keys and notify channels ([#3300](https://github.com/LucasSantana-Dev/Lucky/issues/3300)) ([222dbd8](https://github.com/LucasSantana-Dev/Lucky/commit/222dbd8204b089e2a5c7384a4b99850eb9dd67cf))
* **backend:** start a new session id after discord login ([99f2f94](https://github.com/LucasSantana-Dev/Lucky/commit/99f2f94cc035a1269811a83c81619843eb4285d1))
* **backend:** tidy music stream lifecycle and limit open streams ([#3302](https://github.com/LucasSantana-Dev/Lucky/issues/3302)) ([1030c3e](https://github.com/LucasSantana-Dev/Lucky/commit/1030c3ebfd590118542552a14039331d1b611aa0))
* **bot:** arm the yt-dlp cookies shortcut only on a repeated bot-check ([#3334](https://github.com/LucasSantana-Dev/Lucky/issues/3334)) ([b1bb879](https://github.com/LucasSantana-Dev/Lucky/commit/b1bb87914bc7996ce92f3fc6cd2b4b4f32b0ee76))
* **bot:** check the dj role before the public skip defer ([#3321](https://github.com/LucasSantana-Dev/Lucky/issues/3321)) ([d949bc8](https://github.com/LucasSantana-Dev/Lucky/commit/d949bc8a29f0ebf334fcf3620173529298e8cab0))
* **bot:** clear autoplay per-guild state when a session ends ([#3315](https://github.com/LucasSantana-Dev/Lucky/issues/3315)) ([2f16785](https://github.com/LucasSantana-Dev/Lucky/commit/2f16785a87430b26acc21070d1705e3a4290a328))
* **bot:** close the yt-dlp pipe on kill, end fake children in spec ([#3254](https://github.com/LucasSantana-Dev/Lucky/issues/3254)) ([c08b295](https://github.com/LucasSantana-Dev/Lucky/commit/c08b295a2b435b58b5aae09a40ab57f24f707d9d))
* **bot:** correct recap channel error and queue resolver comment ([#3343](https://github.com/LucasSantana-Dev/Lucky/issues/3343)) ([bc52da7](https://github.com/LucasSantana-Dev/Lucky/commit/bc52da78d59ec317e5eb9ca240004355ccbb11fa))
* **bot:** count only current listeners in voteskip ([#3311](https://github.com/LucasSantana-Dev/Lucky/issues/3311)) ([7095e65](https://github.com/LucasSantana-Dev/Lucky/commit/7095e65f12d1a37f58f58d8971ddc4f6c58d1f8c))
* **bot:** drop the repeat times option that never counted down ([#3319](https://github.com/LucasSantana-Dev/Lucky/issues/3319)) ([33f5e05](https://github.com/LucasSantana-Dev/Lucky/commit/33f5e054fed4d5b332d656373343a7d12d5f9065))
* **bot:** fetch spotify recap covers at 300px so they fit the 64 kb cap ([#3297](https://github.com/LucasSantana-Dev/Lucky/issues/3297)) ([3805c81](https://github.com/LucasSantana-Dev/Lucky/commit/3805c814bc8a8a00cc3584c630d7b4e39c0e8f21))
* **bot:** fill autoplay from the seed before the last.fm profile ([#3336](https://github.com/LucasSantana-Dev/Lucky/issues/3336)) ([9a5584b](https://github.com/LucasSantana-Dev/Lucky/commit/9a5584b67588062d1a4c0dc95b8f84af581b3877))
* **bot:** gate collaborative playlist and apply its limit to every add ([#3324](https://github.com/LucasSantana-Dev/Lucky/issues/3324)) ([944f26d](https://github.com/LucasSantana-Dev/Lucky/commit/944f26d17c478fa7c6de776da838aae132c80ef9))
* **bot:** keep a failed feedback prompt and a racing skip from misfiring ([#3329](https://github.com/LucasSantana-Dev/Lucky/issues/3329)) ([b9dbfce](https://github.com/LucasSantana-Dev/Lucky/commit/b9dbfce2d79c17be8a68c71963bd469c06c09cae))
* **bot:** keep the cross-locale veto from emptying latin autoplay ([#3322](https://github.com/LucasSantana-Dev/Lucky/issues/3322)) ([e63354a](https://github.com/LucasSantana-Dev/Lucky/commit/e63354ad1e8aa4c01baf43a016d3dbeb600c004e))
* **bot:** keep the requested version in the broad youtube query ([#3327](https://github.com/LucasSantana-Dev/Lucky/issues/3327)) ([1185d5b](https://github.com/LucasSantana-Dev/Lucky/commit/1185d5ba6f540dce62bc7bb71267a704412706c3))
* **bot:** let manage server members bypass the voice check ([#3308](https://github.com/LucasSantana-Dev/Lucky/issues/3308)) ([e2fdc6d](https://github.com/LucasSantana-Dev/Lucky/commit/e2fdc6d29262a4d7f4701918076a3b59680e1dbb))
* **bot:** limit music controls to members in the bot's voice channel ([#3292](https://github.com/LucasSantana-Dev/Lucky/issues/3292)) ([fb3317a](https://github.com/LucasSantana-Dev/Lucky/commit/fb3317aeb9657633f61204fc7b8e9f32095850b1))
* **bot:** log recap cover timing and event-loop lag ([#3345](https://github.com/LucasSantana-Dev/Lucky/issues/3345)) ([279c7b7](https://github.com/LucasSantana-Dev/Lucky/commit/279c7b7e8513bdd207355018f368ed4ffdcb61f8)), closes [#3309](https://github.com/LucasSantana-Dev/Lucky/issues/3309) [#2875](https://github.com/LucasSantana-Dev/Lucky/issues/2875)
* **bot:** log the recap cover phase at info with its duration ([#3310](https://github.com/LucasSantana-Dev/Lucky/issues/3310)) ([9fdd006](https://github.com/LucasSantana-Dev/Lucky/commit/9fdd0067658005d23bfe5927cbb509f19c6a6372))
* **bot:** normalise links on playtop and playskip like play ([#3313](https://github.com/LucasSantana-Dev/Lucky/issues/3313)) ([916f4c2](https://github.com/LucasSantana-Dev/Lucky/commit/916f4c2af7cdbe91937393af9945e90fc4ba78a1))
* **bot:** replay persisted guild history when autoplay has nothing left ([#3326](https://github.com/LucasSantana-Dev/Lucky/issues/3326)) ([831e2c0](https://github.com/LucasSantana-Dev/Lucky/commit/831e2c0b1c66e2502bed12af9b41297f906881f5))
* **bot:** resolve kicked queue via resolver, clear collab state ([#3256](https://github.com/LucasSantana-Dev/Lucky/issues/3256)) ([27e7042](https://github.com/LucasSantana-Dev/Lucky/commit/27e70429805662347e5c63a2cd2de1652f8cdaa5))
* **bot:** say a link is unsupported instead of leaking the attachment extractor error ([#3265](https://github.com/LucasSantana-Dev/Lucky/issues/3265)) ([caff05a](https://github.com/LucasSantana-Dev/Lucky/commit/caff05ad563d918b8d9521f8288980eb848ec645))
* **bot:** skip drm encrypted soundcloud uploads before matching ([#3316](https://github.com/LucasSantana-Dev/Lucky/issues/3316)) ([e9ef24a](https://github.com/LucasSantana-Dev/Lucky/commit/e9ef24a307b79773c7977fb9f0dbc803c4b1e01c))
* **bot:** stop bulk kick and role removal from reaching higher members ([#3293](https://github.com/LucasSantana-Dev/Lucky/issues/3293)) ([4344391](https://github.com/LucasSantana-Dev/Lucky/commit/4344391f8443bd46431a80fcfa558673637c2723))
* **bot:** stop moderators from banning, kicking or muting members above them ([#3289](https://github.com/LucasSantana-Dev/Lucky/issues/3289)) ([780dd05](https://github.com/LucasSantana-Dev/Lucky/commit/780dd05079f8a6204f23f06c9b5f138844267dd0))
* **bot:** strip director and producer credits from track titles ([#3338](https://github.com/LucasSantana-Dev/Lucky/issues/3338)) ([48ec669](https://github.com/LucasSantana-Dev/Lucky/commit/48ec66963898a050d86d36e55ed0a20786ee6413))
* **bot:** title sentry messages by category instead of captureMessage ([#3344](https://github.com/LucasSantana-Dev/Lucky/issues/3344)) ([d4e5a3f](https://github.com/LucasSantana-Dev/Lucky/commit/d4e5a3f19d37fa6df8f17ab1e19902b5be88039e))
* **deps:** bump flagged override pins and sentry so prod audit is clean ([#3303](https://github.com/LucasSantana-Dev/Lucky/issues/3303)) ([d620041](https://github.com/LucasSantana-Dev/Lucky/commit/d620041da6776c339e1cd1aa99264a2ec3bb7d91))
* **deps:** bump googlevideo from 4.1.1 to 5.0.1 ([#3260](https://github.com/LucasSantana-Dev/Lucky/issues/3260)) ([eaa714a](https://github.com/LucasSantana-Dev/Lucky/commit/eaa714a62e8947e7662ad85b1cc7d2d2e2a5a0e3))
* **deps:** bump the minor-patch group with 2 updates ([#3258](https://github.com/LucasSantana-Dev/Lucky/issues/3258)) ([effe87a](https://github.com/LucasSantana-Dev/Lucky/commit/effe87a25f02d03d93107b138669e97587e176fc))
* **deps:** give soundcloud.ts its own undici 6 so api v2 calls work ([#3250](https://github.com/LucasSantana-Dev/Lucky/issues/3250)) ([dad7962](https://github.com/LucasSantana-Dev/Lucky/commit/dad79627f7bfac8d59ed8180376fa431d89a3abf))
* **infra:** wait for listeners before recreating the bot on deploy ([#3346](https://github.com/LucasSantana-Dev/Lucky/issues/3346)) ([5e7e61f](https://github.com/LucasSantana-Dev/Lucky/commit/5e7e61fe56e2f0d0402e73f540742552e81c1077)), closes [#2872](https://github.com/LucasSantana-Dev/Lucky/issues/2872)
* **observability:** refresh grafana_ro grants after every deploy migration ([#3299](https://github.com/LucasSantana-Dev/Lucky/issues/3299)) ([c3d53e0](https://github.com/LucasSantana-Dev/Lucky/commit/c3d53e093914450c5ad5451dfff4611c285c5fa5))
* **test:** cap jest max workers in bot and shared ([#3249](https://github.com/LucasSantana-Dev/Lucky/issues/3249)) ([c1a5117](https://github.com/LucasSantana-Dev/Lucky/commit/c1a51174511061dce44a98b083d6a0eb5236d68f))


### Performance Improvements

* **backend:** cache guild member context per user and guild for 30s ([#3317](https://github.com/LucasSantana-Dev/Lucky/issues/3317)) ([cb9cc21](https://github.com/LucasSantana-Dev/Lucky/commit/cb9cc211a8206195c2e4521d8445c6e329f2324e))
* **bot:** match soundcloud re-uploads on tight duration ([#3325](https://github.com/LucasSantana-Dev/Lucky/issues/3325)) ([ba6b807](https://github.com/LucasSantana-Dev/Lucky/commit/ba6b8073714304a7f8f113feaa4984cd554249d8))
* **bot:** skip the last.fm library when seed picks fill the buffer ([#3339](https://github.com/LucasSantana-Dev/Lucky/issues/3339)) ([214c1c7](https://github.com/LucasSantana-Dev/Lucky/commit/214c1c744afa11c4036ab7d79627cb4bf60705af))

## [2.74.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.73.1...v2.74.0) (2026-11-20)


### Features

* **infra:** enable po-token sidecar by default ([#3240](https://github.com/LucasSantana-Dev/Lucky/issues/3240)) ([a908ebe](https://github.com/LucasSantana-Dev/Lucky/commit/a908ebe22df6e45da46ffd3096956b085575ccba))


### Bug Fixes

* **bot:** accept voice channel text chat as recap channel ([#3241](https://github.com/LucasSantana-Dev/Lucky/issues/3241)) ([f561685](https://github.com/LucasSantana-Dev/Lucky/commit/f5616854b108682dc0faf392fa6fff53dd529ddf))
* **deps:** bump the minor-patch group across 1 directory with 5 updates ([#3033](https://github.com/LucasSantana-Dev/Lucky/issues/3033)) ([7b89263](https://github.com/LucasSantana-Dev/Lucky/commit/7b89263babb297ab17265ad8ebd35d3061ac42f8))
* **deps:** bump youtube-dl-exec from 3.1.17 to 3.1.19 ([#2952](https://github.com/LucasSantana-Dev/Lucky/issues/2952)) ([06d70b2](https://github.com/LucasSantana-Dev/Lucky/commit/06d70b2c255bfe087926e4ba25319fd05cdd7cf9))


### Performance Improvements

* **bot:** race soundcloud and yt-dlp in the stream bridge ([#3246](https://github.com/LucasSantana-Dev/Lucky/issues/3246)) ([f4d092a](https://github.com/LucasSantana-Dev/Lucky/commit/f4d092afe1f3005f86a320b2307d83e488d2c719))

## [2.73.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.73.0...v2.73.1) (2026-11-20)


### Bug Fixes

* **bot:** block attachment extractor on playtop youtube arm ([#3232](https://github.com/LucasSantana-Dev/Lucky/issues/3232)) ([f93b614](https://github.com/LucasSantana-Dev/Lucky/commit/f93b614d6496b5eae2bac15866fc57fb63afa71f))

## [2.73.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.72.0...v2.73.0) (2026-11-20)


### Features

* **observability:** add loki and alloy log pipeline to compose profile ([#3221](https://github.com/LucasSantana-Dev/Lucky/issues/3221)) ([c8edcc3](https://github.com/LucasSantana-Dev/Lucky/commit/c8edcc30c1e19cd32ff510787ba162e75c3ef295))


### Bug Fixes

* **prisma:** align afk_statuses guild fk with shipped migration ([#3227](https://github.com/LucasSantana-Dev/Lucky/issues/3227)) ([5049ad2](https://github.com/LucasSantana-Dev/Lucky/commit/5049ad253173e5cf1522635dd1881f784cdbf9ba))

## [2.72.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.71.1...v2.72.0) (2026-11-20)


### Features

* **analytics:** record invite clicks and top.gg vote history ([#3212](https://github.com/LucasSantana-Dev/Lucky/issues/3212)) ([3b42900](https://github.com/LucasSantana-Dev/Lucky/commit/3b4290030e3fdcf9f0018580681cef2bfe789a0a))
* **bot:** purge departed-guild data after a grace period behind a flag ([#3210](https://github.com/LucasSantana-Dev/Lucky/issues/3210)) ([fee3a9c](https://github.com/LucasSantana-Dev/Lucky/commit/fee3a9cae74e39265229fbd3df1105f617acd9c7)), closes [#2377](https://github.com/LucasSantana-Dev/Lucky/issues/2377)
* **observability:** product dashboard and command event drop alert ([#3216](https://github.com/LucasSantana-Dev/Lucky/issues/3216)) ([911c307](https://github.com/LucasSantana-Dev/Lucky/commit/911c307d69ffb13f48ab2e92a6423df2b2ba1ca0))


### Bug Fixes

* **frontend:** cover storage, processors, retention and rights in privacy policy ([#3214](https://github.com/LucasSantana-Dev/Lucky/issues/3214)) ([4a86c0b](https://github.com/LucasSantana-Dev/Lucky/commit/4a86c0b2992c7f171e32a3b97579daecfc895aaf))

## [2.71.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.71.0...v2.71.1) (2026-11-20)


### Bug Fixes

* **bot:** ask yt-dlp for visionos alone on cookie-less attempts ([#3201](https://github.com/LucasSantana-Dev/Lucky/issues/3201)) ([e2144c9](https://github.com/LucasSantana-Dev/Lucky/commit/e2144c93aeef3263af1dce9e30055a8b7da09d43))
* **frontend:** fix heading structure and error text contrast ([#3198](https://github.com/LucasSantana-Dev/Lucky/issues/3198)) ([a9aea40](https://github.com/LucasSantana-Dev/Lucky/commit/a9aea4057321546346c58bcf70a8e93881185705))
* **frontend:** keep header controls reachable at 375px ([#3199](https://github.com/LucasSantana-Dev/Lucky/issues/3199)) ([60c2835](https://github.com/LucasSantana-Dev/Lucky/commit/60c283502a87e52a86b77d865e5c829ea1036a9b))
* **frontend:** render bold and links on the changelog page ([#3200](https://github.com/LucasSantana-Dev/Lucky/issues/3200)) ([8a5b3c7](https://github.com/LucasSantana-Dev/Lucky/commit/8a5b3c7fc954df5a7b150e87c383b82f38b97f2f))
* **frontend:** show a retryable error when the server list fails ([#3202](https://github.com/LucasSantana-Dev/Lucky/issues/3202)) ([576a2d0](https://github.com/LucasSantana-Dev/Lucky/commit/576a2d01c50887019cec147b49dc5b5a68bb69cd))

## [2.71.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.70.0...v2.71.0) (2026-11-20)


### Features

* **observability:** count session restores and autoplay history replays ([#3154](https://github.com/LucasSantana-Dev/Lucky/issues/3154)) ([750603e](https://github.com/LucasSantana-Dev/Lucky/commit/750603e06343dfe8ffe307e1383a785355dd5426))


### Bug Fixes

* **backend:** reject embed fields that are never stored ([#3179](https://github.com/LucasSantana-Dev/Lucky/issues/3179)) ([a895424](https://github.com/LucasSantana-Dev/Lucky/commit/a89542454899f81374bcbe0884d50edecf4d002e))
* **bot:** block autoplay re-queue of near-duplicate titles across sources ([#3156](https://github.com/LucasSantana-Dev/Lucky/issues/3156)) ([477f986](https://github.com/LucasSantana-Dev/Lucky/commit/477f9866b8635b9ae192e17af3ff5bdc4f499e5b))
* **bot:** cut dotted featuring credits before the last.fm tag retry ([#3162](https://github.com/LucasSantana-Dev/Lucky/issues/3162)) ([da5468c](https://github.com/LucasSantana-Dev/Lucky/commit/da5468ca3aba4b2bbf9ad7f59c17abef72f6a306))
* **bot:** keep the play probe out of breaker_open failure counts ([#3167](https://github.com/LucasSantana-Dev/Lucky/issues/3167)) ([9e4bea3](https://github.com/LucasSantana-Dev/Lucky/commit/9e4bea3ae3207300c9cb74bc13890274fc991f9f))
* **bot:** log guild queue resolution misses at debug level ([#3168](https://github.com/LucasSantana-Dev/Lucky/issues/3168)) ([8c2ca1f](https://github.com/LucasSantana-Dev/Lucky/commit/8c2ca1f3a5d7dfb678716dc5fa2245e53140bc0b))
* **bot:** resume the current track at its saved position after a restart ([#3163](https://github.com/LucasSantana-Dev/Lucky/issues/3163)) ([0431e18](https://github.com/LucasSantana-Dev/Lucky/commit/0431e18aa7c090a735196bd51e31ab3266fd2924))
* **bot:** stamp the playlist flag on tracks queued via play-at-top ([#3160](https://github.com/LucasSantana-Dev/Lucky/issues/3160)) ([1fa7efe](https://github.com/LucasSantana-Dev/Lucky/commit/1fa7efec6faf237a968d1c0d3279ee191c5ad7c0))
* **bot:** stop yt-dlp when a playing stream is skipped ([#3164](https://github.com/LucasSantana-Dev/Lucky/issues/3164)) ([f1efa58](https://github.com/LucasSantana-Dev/Lucky/commit/f1efa584953f8b8f7f0665b76930d22c4a8a06d8))
* **dashboard:** cancel stale automod loads on guild switch ([#3166](https://github.com/LucasSantana-Dev/Lucky/issues/3166)) ([d417fec](https://github.com/LucasSantana-Dev/Lucky/commit/d417fec062a7ff43387154594d67e5e07209b388))
* **dashboard:** filter server logs by level and drop stale responses ([#3157](https://github.com/LucasSantana-Dev/Lucky/issues/3157)) ([e2be040](https://github.com/LucasSantana-Dev/Lucky/commit/e2be040a42018f5147f386b75127e0340bc81612))
* **dashboard:** localize the bot invite toasts ([#3169](https://github.com/LucasSantana-Dev/Lucky/issues/3169)) ([383b0f5](https://github.com/LucasSantana-Dev/Lucky/commit/383b0f5c2b35d90c14f56c546e14e7c51f814416))
* **lint:** keep eslint-disable directives in the pre-commit hook ([#3171](https://github.com/LucasSantana-Dev/Lucky/issues/3171)) ([3fdef03](https://github.com/LucasSantana-Dev/Lucky/commit/3fdef0316b203aa03e5bad21a1d76128cdd4b05e))
* **shared:** sanitize the string fallbacks of the pretty logger ([#3161](https://github.com/LucasSantana-Dev/Lucky/issues/3161)) ([9f7c3ff](https://github.com/LucasSantana-Dev/Lucky/commit/9f7c3ff6afb53576e2397237b04e6c9c7b5d2faf))

## [2.70.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.69.0...v2.70.0) (2026-11-20)


### Features

* **bot:** /album picks the album that matches name and artist ([#3090](https://github.com/LucasSantana-Dev/Lucky/issues/3090)) ([89c5cc7](https://github.com/LucasSantana-Dev/Lucky/commit/89c5cc73c15ce215a237f9148337e7e169345381))
* **bot:** queue the whole album from an album request in /play ([#3054](https://github.com/LucasSantana-Dev/Lucky/issues/3054)) ([2c97b72](https://github.com/LucasSantana-Dev/Lucky/commit/2c97b722affb624304d28255dada6cce41c40395))
* **bot:** repost buried now-playing controls at the bottom ([#3058](https://github.com/LucasSantana-Dev/Lucky/issues/3058)) ([a694d7a](https://github.com/LucasSantana-Dev/Lucky/commit/a694d7ae0691578ea161cc8775deec0f04daa1f5))
* **bot:** show album and track number in now playing ([#3103](https://github.com/LucasSantana-Dev/Lucky/issues/3103)) ([2eb7919](https://github.com/LucasSantana-Dev/Lucky/commit/2eb79194758beee3b5e131f64c1526b416579967))
* **bot:** shuffle and play next options on /album ([#3095](https://github.com/LucasSantana-Dev/Lucky/issues/3095)) ([509edb1](https://github.com/LucasSantana-Dev/Lucky/commit/509edb13afa823b42ee83b3a42c98bdd3c33cc35))
* **bot:** suggest albums while typing /album ([#3093](https://github.com/LucasSantana-Dev/Lucky/issues/3093)) ([7100ef5](https://github.com/LucasSantana-Dev/Lucky/commit/7100ef536fccc27b7d55bb56e318c42e63f985f3))
* **bot:** synthetic play probe every 15 minutes and after boot ([#3113](https://github.com/LucasSantana-Dev/Lucky/issues/3113)) ([225e35e](https://github.com/LucasSantana-Dev/Lucky/commit/225e35e86d06e7a89c434f1b6882ea0e414b5ddb))
* **observability:** alert and panels on failed play share ([#3102](https://github.com/LucasSantana-Dev/Lucky/issues/3102)) ([f2f85cf](https://github.com/LucasSantana-Dev/Lucky/commit/f2f85cfe175df8d32df9c281b0c5f7f48111c3a7))


### Bug Fixes

* **backend:** log a cancelled oauth consent as a warning ([#3078](https://github.com/LucasSantana-Dev/Lucky/issues/3078)) ([6e923e8](https://github.com/LucasSantana-Dev/Lucky/commit/6e923e89c71e74d424f44795a6b40f69f62eeeec))
* **backend:** reject forum and media channels as the mod-log channel ([#3141](https://github.com/LucasSantana-Dev/Lucky/issues/3141)) ([9e91974](https://github.com/LucasSantana-Dev/Lucky/commit/9e9197456128bbf40196b7a39dc07eb40e26c259))
* **backend:** stop sending extension csp reports to sentry ([#3134](https://github.com/LucasSantana-Dev/Lucky/issues/3134)) ([0b84c09](https://github.com/LucasSantana-Dev/Lucky/commit/0b84c09058e2153a0dd994b12c6e94326726a45c))
* **backend:** stop warning on expected forum thread 404s ([#3138](https://github.com/LucasSantana-Dev/Lucky/issues/3138)) ([2910b23](https://github.com/LucasSantana-Dev/Lucky/commit/2910b23d0f11a249c3d813c15a37670fcb4212f9))
* **bot:** add an overlap guard to the watchdog scans ([#3110](https://github.com/LucasSantana-Dev/Lucky/issues/3110)) ([20cf989](https://github.com/LucasSantana-Dev/Lucky/commit/20cf989dbeab51b6b8f7ff35257211c7fc2d1e29))
* **bot:** add init, pid cap and grace period to bot container ([#3117](https://github.com/LucasSantana-Dev/Lucky/issues/3117)) ([808001e](https://github.com/LucasSantana-Dev/Lucky/commit/808001e6f1643de8c641dae3579183579895d0ed))
* **bot:** apply the autoplay preference to a queue restored on boot ([#3063](https://github.com/LucasSantana-Dev/Lucky/issues/3063)) ([6f12b7c](https://github.com/LucasSantana-Dev/Lucky/commit/6f12b7c2fbb16b19a5e145aebc33fc81fd566707))
* **bot:** await music snapshot saves before client.destroy on shutdown ([#3100](https://github.com/LucasSantana-Dev/Lucky/issues/3100)) ([cc9d4e4](https://github.com/LucasSantana-Dev/Lucky/commit/cc9d4e4cbdcfcba6981cf3fcc948a51da51d049e))
* **bot:** back off a dead rss feed and tell the guild once ([#3133](https://github.com/LucasSantana-Dev/Lucky/issues/3133)) ([154c7ce](https://github.com/LucasSantana-Dev/Lucky/commit/154c7cec4253d6298de03c50a4c31b34ae473971))
* **bot:** bound each autoplay refill with a 30s deadline ([#2981](https://github.com/LucasSantana-Dev/Lucky/issues/2981)) ([#3104](https://github.com/LucasSantana-Dev/Lucky/issues/3104)) ([4f51ab8](https://github.com/LucasSantana-Dev/Lucky/commit/4f51ab86cd1d7ee8f4a387327791d4e4baf0a494))
* **bot:** catch suffixed covers and repeat versions in autoplay ([#3041](https://github.com/LucasSantana-Dev/Lucky/issues/3041)) ([c6991d4](https://github.com/LucasSantana-Dev/Lucky/commit/c6991d48b86c05ecb72785bde2436551905db16e))
* **bot:** clear the idle-disconnect timer when a queue is deleted ([#3106](https://github.com/LucasSantana-Dev/Lucky/issues/3106)) ([df25afe](https://github.com/LucasSantana-Dev/Lucky/commit/df25afee0a17108f05db8963de5a97399126dc8f))
* **bot:** clear the queue when the bot is kicked from voice ([#3037](https://github.com/LucasSantana-Dev/Lucky/issues/3037)) ([3dfb7f7](https://github.com/LucasSantana-Dev/Lucky/commit/3dfb7f777d869b40d68db4096172ea15a1a2ee26))
* **bot:** count queued tracks after the asmr filter ([#3091](https://github.com/LucasSantana-Dev/Lucky/issues/3091)) ([9b46574](https://github.com/LucasSantana-Dev/Lucky/commit/9b46574dbe7aa902f1a235a38aaec930d66f53cb))
* **bot:** count the yt-dlp spawn against the stream start budget ([#3130](https://github.com/LucasSantana-Dev/Lucky/issues/3130)) ([f871f76](https://github.com/LucasSantana-Dev/Lucky/commit/f871f767fe8bc07b677d0fcfa3a3b91452b90c57))
* **bot:** decay implicit artist dislikes with age ([#2950](https://github.com/LucasSantana-Dev/Lucky/issues/2950)) ([#3120](https://github.com/LucasSantana-Dev/Lucky/issues/3120)) ([7da3b6d](https://github.com/LucasSantana-Dev/Lucky/commit/7da3b6d0ed4a923d594114cb76aaec8d47eedf1b))
* **bot:** dedupe the autoplay history replay pool by song ([#3077](https://github.com/LucasSantana-Dev/Lucky/issues/3077)) ([#3101](https://github.com/LucasSantana-Dev/Lucky/issues/3101)) ([bd23408](https://github.com/LucasSantana-Dev/Lucky/commit/bd2340836151c35f467cdb2a1cf867525afd2aac))
* **bot:** demote a version-marked hit only for the same song ([#3052](https://github.com/LucasSantana-Dev/Lucky/issues/3052)) ([6f0dc68](https://github.com/LucasSantana-Dev/Lucky/commit/6f0dc680efa9c420643808d947b80cdfedfccad4))
* **bot:** drop stale autoplay picks when restoring a session ([#3045](https://github.com/LucasSantana-Dev/Lucky/issues/3045)) ([ec2f7a3](https://github.com/LucasSantana-Dev/Lucky/commit/ec2f7a320e0094478bf0673807fb9f22a20762b7))
* **bot:** end the queue when a failed stream leaves nothing to play ([#3098](https://github.com/LucasSantana-Dev/Lucky/issues/3098)) ([b9540d4](https://github.com/LucasSantana-Dev/Lucky/commit/b9540d48b662a75a98e24d0d290043ffe63cd4ba))
* **bot:** ignore a second station click while one is starting ([#2922](https://github.com/LucasSantana-Dev/Lucky/issues/2922)) ([#3112](https://github.com/LucasSantana-Dev/Lucky/issues/3112)) ([9eb53b7](https://github.com/LucasSantana-Dev/Lucky/commit/9eb53b798f802e9bc5f144b3d4ab8ac719b216d8))
* **bot:** keep /play from starting autoplay picks while a track loads ([#3048](https://github.com/LucasSantana-Dev/Lucky/issues/3048)) ([13a2810](https://github.com/LucasSantana-Dev/Lucky/commit/13a28100ee9baf618d6e3447cc0d8db664fad8b2))
* **bot:** keep combining marks in artist and track keys ([#2951](https://github.com/LucasSantana-Dev/Lucky/issues/2951)) ([#3115](https://github.com/LucasSantana-Dev/Lucky/issues/3115)) ([401a5cb](https://github.com/LucasSantana-Dev/Lucky/commit/401a5cbcda67fde50b68771fa4f8f837ad824754))
* **bot:** keep covers and other versions out of autoplay ([#3032](https://github.com/LucasSantana-Dev/Lucky/issues/3032)) ([4299db7](https://github.com/LucasSantana-Dev/Lucky/commit/4299db7c8deeb0de9258588c06544bed96f4e79d))
* **bot:** keep karaoke backing tracks out of autoplay ([#3066](https://github.com/LucasSantana-Dev/Lucky/issues/3066)) ([104d346](https://github.com/LucasSantana-Dev/Lucky/commit/104d346f86b34fc4d123a9da89e7e7f2b2ceaf5d))
* **bot:** keep only the similar artist's hit in seed-similar autoplay ([#3043](https://github.com/LucasSantana-Dev/Lucky/issues/3043)) ([3c1f180](https://github.com/LucasSantana-Dev/Lucky/commit/3c1f18051624198c34cc8de781249116909aba7d))
* **bot:** keep the orphan scan off a live queue between tracks ([#3071](https://github.com/LucasSantana-Dev/Lucky/issues/3071)) ([#3074](https://github.com/LucasSantana-Dev/Lucky/issues/3074)) ([0ff0f57](https://github.com/LucasSantana-Dev/Lucky/commit/0ff0f57cc31e389ba01573d2d60a0197b510374d))
* **bot:** keep the song name when a dash suffix is a release tag ([#3126](https://github.com/LucasSantana-Dev/Lucky/issues/3126)) ([7a97459](https://github.com/LucasSantana-Dev/Lucky/commit/7a974590a00505439b77fedd068e97709f16ae47))
* **bot:** keep youtubei off soundcloud text searches ([#3023](https://github.com/LucasSantana-Dev/Lucky/issues/3023)) ([696d079](https://github.com/LucasSantana-Dev/Lucky/commit/696d079aee388024729cd540042cee4798ffeb2b))
* **bot:** let /play forgive typos anywhere in the query ([#3039](https://github.com/LucasSantana-Dev/Lucky/issues/3039)) ([c0218ee](https://github.com/LucasSantana-Dev/Lucky/commit/c0218ee1803ca2e7220063eee244048b32a44832))
* **bot:** log play no-results as a warning without the query ([#3080](https://github.com/LucasSantana-Dev/Lucky/issues/3080)) ([#3109](https://github.com/LucasSantana-Dev/Lucky/issues/3109)) ([8d2a855](https://github.com/LucasSantana-Dev/Lucky/commit/8d2a855c57440af0f52a35a70a8d530bca9540d3))
* **bot:** log why the process exits, synchronously ([#3116](https://github.com/LucasSantana-Dev/Lucky/issues/3116)) ([4686d2a](https://github.com/LucasSantana-Dev/Lucky/commit/4686d2a2da7f0894f3e5991674a1712b69705873))
* **bot:** pin the raid viewer count to an english locale ([#3135](https://github.com/LucasSantana-Dev/Lucky/issues/3135)) ([4c77f31](https://github.com/LucasSantana-Dev/Lucky/commit/4c77f311cec84c6f934612a0e344931b1f53b1a2))
* **bot:** record a guild leave with no name, skip outages ([#3083](https://github.com/LucasSantana-Dev/Lucky/issues/3083)) ([#3096](https://github.com/LucasSantana-Dev/Lucky/issues/3096)) ([af30fa5](https://github.com/LucasSantana-Dev/Lucky/commit/af30fa5104430d7b7fe82a83b5ccaf820e2014b2))
* **bot:** report a failed recommendation feedback write ([#2686](https://github.com/LucasSantana-Dev/Lucky/issues/2686)) ([#3123](https://github.com/LucasSantana-Dev/Lucky/issues/3123)) ([bbf58b6](https://github.com/LucasSantana-Dev/Lucky/commit/bbf58b618271b615f76fba5c125591fe310e9a3a))
* **bot:** run one session restore per guild at a time ([#3028](https://github.com/LucasSantana-Dev/Lucky/issues/3028)) ([2fe3be8](https://github.com/LucasSantana-Dev/Lucky/commit/2fe3be8debc150a4374095f41bc1bdd89a063648))
* **bot:** run the seed collectors without a requester ([#3072](https://github.com/LucasSantana-Dev/Lucky/issues/3072)) ([#3075](https://github.com/LucasSantana-Dev/Lucky/issues/3075)) ([de33f0d](https://github.com/LucasSantana-Dev/Lucky/commit/de33f0dfa0a260deec348015167d006e31b66fdf))
* **bot:** send one breaker-open event per episode ([#3082](https://github.com/LucasSantana-Dev/Lucky/issues/3082)) ([#3118](https://github.com/LucasSantana-Dev/Lucky/issues/3118)) ([9d9de35](https://github.com/LucasSantana-Dev/Lucky/commit/9d9de35b72935455386d630f71b3694c88df67a5))
* **bot:** skip covers when the original is in the autoplay batch ([#3030](https://github.com/LucasSantana-Dev/Lucky/issues/3030)) ([55464c7](https://github.com/LucasSantana-Dev/Lucky/commit/55464c7eec397584c3aea422e51ad77c0c2df529))
* **bot:** stop a second parallel bridge stream of the same track ([#3108](https://github.com/LucasSantana-Dev/Lucky/issues/3108)) ([fd6b110](https://github.com/LucasSantana-Dev/Lucky/commit/fd6b11092b24cd2172a2f5952b86591ad24f97db))
* **bot:** stop logging a slow boot restore as failed ([#3114](https://github.com/LucasSantana-Dev/Lucky/issues/3114)) ([1f0cf9b](https://github.com/LucasSantana-Dev/Lucky/commit/1f0cf9b6e01c7f4a31490469a72eab624929e540))
* **bot:** stop ranking spotify searches for the us market ([#3056](https://github.com/LucasSantana-Dev/Lucky/issues/3056)) ([0f92e74](https://github.com/LucasSantana-Dev/Lucky/commit/0f92e740c924dce82daa6ce241dede6be9477805))
* **bot:** stop retrying now-playing in an unwritable channel ([#3084](https://github.com/LucasSantana-Dev/Lucky/issues/3084)) ([#3105](https://github.com/LucasSantana-Dev/Lucky/issues/3105)) ([bbfe4f9](https://github.com/LucasSantana-Dev/Lucky/commit/bbfe4f9c445a176bfd5e7f0d7f18154847cbb086))
* **bot:** stop retrying twitch eventsub on 401 ([#3131](https://github.com/LucasSantana-Dev/Lucky/issues/3131)) ([25dc360](https://github.com/LucasSantana-Dev/Lucky/commit/25dc360a80bb0f0d2162f60e642b246c98cf0f02))
* **bot:** translate the playback command status labels ([#3009](https://github.com/LucasSantana-Dev/Lucky/issues/3009)) ([#3136](https://github.com/LucasSantana-Dev/Lucky/issues/3136)) ([eb3fbd1](https://github.com/LucasSantana-Dev/Lucky/commit/eb3fbd1685122b875637431ca544150d08420a79))
* **bot:** treat expired interactions as expected ([#3085](https://github.com/LucasSantana-Dev/Lucky/issues/3085)) ([#3127](https://github.com/LucasSantana-Dev/Lucky/issues/3127)) ([4a73332](https://github.com/LucasSantana-Dev/Lucky/commit/4a733329640c796b97467a41b6709a97f0f0c860))
* **bot:** trim album query punctuation without a backtracking regex ([#3060](https://github.com/LucasSantana-Dev/Lucky/issues/3060)) ([92a5930](https://github.com/LucasSantana-Dev/Lucky/commit/92a593050b47ca04d865c84091552d703dccdd91))
* **ci:** match only root package json files in the changes job ([#3122](https://github.com/LucasSantana-Dev/Lucky/issues/3122)) ([b6ddff8](https://github.com/LucasSantana-Dev/Lucky/commit/b6ddff8df7397befff21e3685970f9e487915852))
* **ci:** pass the sentry dsn to the frontend deploy ([#3121](https://github.com/LucasSantana-Dev/Lucky/issues/3121)) ([c65aab0](https://github.com/LucasSantana-Dev/Lucky/commit/c65aab00acaea54c7021c3f5bf0197de0952fc3e))
* **ci:** run checks on stacked pull requests ([#3128](https://github.com/LucasSantana-Dev/Lucky/issues/3128)) ([7560415](https://github.com/LucasSantana-Dev/Lucky/commit/75604156411e9008470764b372f4c6a129051280))
* **compose:** require an image tag, no silent latest default ([#3107](https://github.com/LucasSantana-Dev/Lucky/issues/3107)) ([de8453e](https://github.com/LucasSantana-Dev/Lucky/commit/de8453e166c3329b57fcf01cbd0e7df9ef8311cf))
* **dashboard:** let embed edits clear title, description, color, fields ([#3137](https://github.com/LucasSantana-Dev/Lucky/issues/3137)) ([03d4527](https://github.com/LucasSantana-Dev/Lucky/commit/03d4527a682fb5c2d314146b22ca44eabb4154c5))
* **deploy:** probe postgres readiness as the configured user ([#3111](https://github.com/LucasSantana-Dev/Lucky/issues/3111)) ([62cbfd8](https://github.com/LucasSantana-Dev/Lucky/commit/62cbfd8d28678deb61d919662ccf6342ffcf989f))
* **deploy:** resolve the image tag before resetting the prod checkout ([#3099](https://github.com/LucasSantana-Dev/Lucky/issues/3099)) ([e66245b](https://github.com/LucasSantana-Dev/Lucky/commit/e66245b2ce0b999629e4717449ccf7674e058649))
* **frontend:** raise focus ring contrast and unify ring spec ([#3142](https://github.com/LucasSantana-Dev/Lucky/issues/3142)) ([0e49e55](https://github.com/LucasSantana-Dev/Lucky/commit/0e49e55731ecd0b62f30abc57031f1005f4e7d31))
* **scripts:** run the audit gate on windows ([#3125](https://github.com/LucasSantana-Dev/Lucky/issues/3125)) ([f3653fc](https://github.com/LucasSantana-Dev/Lucky/commit/f3653fc96419a2d44b8ea319d66e5a8764e0ee27))
* **shared:** remove the dead sentry profiles sample rate option ([#3140](https://github.com/LucasSantana-Dev/Lucky/issues/3140)) ([f4916b6](https://github.com/LucasSantana-Dev/Lucky/commit/f4916b607b54911d3914e6138ee24e48c75c8f46))
* **shared:** use the configured market for artist tracks ([#3124](https://github.com/LucasSantana-Dev/Lucky/issues/3124)) ([#3129](https://github.com/LucasSantana-Dev/Lucky/issues/3129)) ([fde72e0](https://github.com/LucasSantana-Dev/Lucky/commit/fde72e01360c76748a9bb4473a9b305597f18156))
* **tooling:** make db:generate shell-agnostic, run it in type:check ([#3132](https://github.com/LucasSantana-Dev/Lucky/issues/3132)) ([fa0ea88](https://github.com/LucasSantana-Dev/Lucky/commit/fa0ea88e6393f7c1a714b1aa8608a18f78a96fad))

## [2.69.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.68.0...v2.69.0) (2026-11-13)


### Features

* **bot:** post the public slash commands to discordbotlist.com ([#3016](https://github.com/LucasSantana-Dev/Lucky/issues/3016)) ([3fd06dc](https://github.com/LucasSantana-Dev/Lucky/commit/3fd06dcf694f1904d6750694670ecf0862723188))

## [2.68.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.67.0...v2.68.0) (2026-11-13)


### Features

* **bot:** block asmr before it reaches the queue ([#3000](https://github.com/LucasSantana-Dev/Lucky/issues/3000)) ([0ccd170](https://github.com/LucasSantana-Dev/Lucky/commit/0ccd17072f22bd8aa2d4bea69e6ed3221447e5b8))
* **bot:** compact music messages ([#3007](https://github.com/LucasSantana-Dev/Lucky/issues/3007)) ([323f012](https://github.com/LucasSantana-Dev/Lucky/commit/323f012c5ceca06d8b11b09ca457fdaa27f9da1a))


### Bug Fixes

* **backend:** keep the first utm_source when the key repeats ([#3014](https://github.com/LucasSantana-Dev/Lucky/issues/3014)) ([e67a1d3](https://github.com/LucasSantana-Dev/Lucky/commit/e67a1d337b23f7cb8be8822dd0da661cd627bd15))
* **backend:** record the landing source of a bot add ([#3012](https://github.com/LucasSantana-Dev/Lucky/issues/3012)) ([514be04](https://github.com/LucasSantana-Dev/Lucky/commit/514be0469dc6bd353ce505c9907f68437efeda7e))
* **bot:** ask yt-dlp for the visionos client first ([#3003](https://github.com/LucasSantana-Dev/Lucky/issues/3003)) ([cf8890b](https://github.com/LucasSantana-Dev/Lucky/commit/cf8890b6115e2bb8283de66d9fd58a9783f1e120))
* **bot:** stop /skip resume from replacing the loading request ([#2997](https://github.com/LucasSantana-Dev/Lucky/issues/2997)) ([f9a928b](https://github.com/LucasSantana-Dev/Lucky/commit/f9a928bec0149c58e885a83df057a7114cd8a26e))
* **music:** color track embeds by action, not by source ([#2998](https://github.com/LucasSantana-Dev/Lucky/issues/2998)) ([8e84cda](https://github.com/LucasSantana-Dev/Lucky/commit/8e84cda958124c35427ee36f468a9a24f68ab172))

## [2.67.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.66.2...v2.67.0) (2026-11-10)


### Features

* **bot:** post server count to discordbotlist and discord.bots.gg ([#2994](https://github.com/LucasSantana-Dev/Lucky/issues/2994)) ([e67581a](https://github.com/LucasSantana-Dev/Lucky/commit/e67581a2a77babb00c37dd6bc7a2e6d5461a0cf9))

## [2.66.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.66.1...v2.66.2) (2026-11-10)


### Bug Fixes

* **bot:** kill yt-dlp when the player drops its stream ([#2992](https://github.com/LucasSantana-Dev/Lucky/issues/2992)) ([c23b884](https://github.com/LucasSantana-Dev/Lucky/commit/c23b8848eae0abb7c12129e6154940405385eaa6))
* **bot:** persist spotify 429 block and skip spotify while blocked ([#2989](https://github.com/LucasSantana-Dev/Lucky/issues/2989)) ([017f679](https://github.com/LucasSantana-Dev/Lucky/commit/017f679e6964dafc5af408de610f418312c26402))
* **bot:** scope yt-dlp breaker to 403/botcheck, batch failure embeds ([#2988](https://github.com/LucasSantana-Dev/Lucky/issues/2988)) ([f7ec6bb](https://github.com/LucasSantana-Dev/Lucky/commit/f7ec6bb34aca88828f8faded96df5a0ab919ab01))
* **bot:** watchdog replay and /skip early defer ([#2987](https://github.com/LucasSantana-Dev/Lucky/issues/2987)) ([a826621](https://github.com/LucasSantana-Dev/Lucky/commit/a826621a4adb163f9df3f5ba30d905e8bd85ce2b))

## [2.66.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.66.0...v2.66.1) (2026-11-09)


### Bug Fixes

* **bot:** set the cookies retry budget just above the measured p100 (12s) ([#2928](https://github.com/LucasSantana-Dev/Lucky/issues/2928)) ([08c2ff7](https://github.com/LucasSantana-Dev/Lucky/commit/08c2ff7c3c71b07aeae3a1b83f994508414ca72b))

## [2.66.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.65.0...v2.66.0) (2026-11-09)


### Features

* **bot:** play this week's mix button on the recap card ([#2881](https://github.com/LucasSantana-Dev/Lucky/issues/2881)) ([db6810a](https://github.com/LucasSantana-Dev/Lucky/commit/db6810aad5858a7c2dd8d913f4628fcb6bad31e0))


### Bug Fixes

* **growth:** record source for landing CTA and /invite utm_source ([#2882](https://github.com/LucasSantana-Dev/Lucky/issues/2882)) ([b0b17e3](https://github.com/LucasSantana-Dev/Lucky/commit/b0b17e35f33ff6b7909a485aa8e770d55e754522))
* **shared:** stop double-encoding ServerLog.details ([#2878](https://github.com/LucasSantana-Dev/Lucky/issues/2878)) ([c699ffc](https://github.com/LucasSantana-Dev/Lucky/commit/c699ffca2492a2297f308617d167c79b53e3b886))
* **test:** harden flaky page tests ([#2892](https://github.com/LucasSantana-Dev/Lucky/issues/2892)) ([71deb30](https://github.com/LucasSantana-Dev/Lucky/commit/71deb3012608e050186a17f893777408d33fe523))

## [2.65.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.64.2...v2.65.0) (2026-11-09)


### Features

* **invite:** record join source for /invite and the bot command ([#2966](https://github.com/LucasSantana-Dev/Lucky/issues/2966)) ([e068067](https://github.com/LucasSantana-Dev/Lucky/commit/e0680679bff0575a8b9b4475387fae2504c38633))


### Bug Fixes

* **bot:** search a failed YouTube link by its title on Spotify/SoundCloud ([#2967](https://github.com/LucasSantana-Dev/Lucky/issues/2967)) ([6150476](https://github.com/LucasSantana-Dev/Lucky/commit/615047639189cad25d4fad3e73976b615157b569))
* **render:** bump tokio for RUSTSEC-2026-0386 ([#2964](https://github.com/LucasSantana-Dev/Lucky/issues/2964)) ([26a8485](https://github.com/LucasSantana-Dev/Lucky/commit/26a84859c3172b0856b5388e4071f94ca37a80de))

## [2.64.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.64.1...v2.64.2) (2026-11-09)


### Bug Fixes

* **bot:** autoplay drops off-artist hits and gates profile boost ([#2958](https://github.com/LucasSantana-Dev/Lucky/issues/2958)) ([8397ac8](https://github.com/LucasSantana-Dev/Lucky/commit/8397ac89c660c736283aa5f42cbf9549b78175ff))
* **bot:** autoplay mixes in seed and related artists ([#2962](https://github.com/LucasSantana-Dev/Lucky/issues/2962)) ([46ad0fd](https://github.com/LucasSantana-Dev/Lucky/commit/46ad0fdb1f414990070250277c80e07d22edccff))
* **bot:** log full mood, genre families and vetoes in autoplay audit ([#2960](https://github.com/LucasSantana-Dev/Lucky/issues/2960)) ([85f6222](https://github.com/LucasSantana-Dev/Lucky/commit/85f62225ec62ab212f943e1074456d0df66c54fb))

## [2.64.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.64.0...v2.64.1) (2026-11-07)


### Bug Fixes

* **bot:** autoplay keeps playing ([#2941](https://github.com/LucasSantana-Dev/Lucky/issues/2941)) ([8885def](https://github.com/LucasSantana-Dev/Lucky/commit/8885defe549c73adf8ffca4788cb3b909083d13c))
* **bot:** autoplay stays on the session's vibe ([#2943](https://github.com/LucasSantana-Dev/Lucky/issues/2943)) ([0941601](https://github.com/LucasSantana-Dev/Lucky/commit/09416013ca4bff2f29c1532719a283bcfbe2b304))
* **bot:** keep the refill retry alive on empty queue ([#2948](https://github.com/LucasSantana-Dev/Lucky/issues/2948)) ([b54143c](https://github.com/LucasSantana-Dev/Lucky/commit/b54143c0cebd43f2ec93ebfa0add96fb4db596e3))
* **bot:** pick the right track when the artist follows the song ([#2936](https://github.com/LucasSantana-Dev/Lucky/issues/2936)) ([1c95683](https://github.com/LucasSantana-Dev/Lucky/commit/1c95683e2182289b38d6007fac338f63b43c6eed))
* **bot:** stream recovery never recovers its own replacement ([#2918](https://github.com/LucasSantana-Dev/Lucky/issues/2918)) ([b5d6ffc](https://github.com/LucasSantana-Dev/Lucky/commit/b5d6ffcf9bd24668459e9164fc926b279cb7a381))
* **deps:** clear audit gate advisories ([#2929](https://github.com/LucasSantana-Dev/Lucky/issues/2929)) ([#2946](https://github.com/LucasSantana-Dev/Lucky/issues/2946)) ([abead16](https://github.com/LucasSantana-Dev/Lucky/commit/abead166f9bbd1716bc3bbb455eed61c0f1b4972))


### Performance Improvements

* **bot:** skip plain yt-dlp attempt while youtube bot-checks it ([#2923](https://github.com/LucasSantana-Dev/Lucky/issues/2923)) ([9c0b326](https://github.com/LucasSantana-Dev/Lucky/commit/9c0b326195a3f27fe96a199e7cd767ff3361bef7))

## [2.64.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.63.3...v2.64.0) (2026-10-21)


### Features

* **bot:** bgutil po_token provider for yt-dlp, opt-in by env ([#2912](https://github.com/LucasSantana-Dev/Lucky/issues/2912)) ([e9d532e](https://github.com/LucasSantana-Dev/Lucky/commit/e9d532eb48bde46e00224b533b057893211d7eb2))
* **bot:** spotify isrc lookup and resolution cache for both sources ([#2915](https://github.com/LucasSantana-Dev/Lucky/issues/2915)) ([0f26956](https://github.com/LucasSantana-Dev/Lucky/commit/0f269569d0f133b77b6c32ad5a6614cd06cbeef1))
* **bot:** youtubei native stream stage in the bridge before soundcloud ([#2913](https://github.com/LucasSantana-Dev/Lucky/issues/2913)) ([d3d4845](https://github.com/LucasSantana-Dev/Lucky/commit/d3d484525af026fd034f5593bc8712dcbce9f848))


### Bug Fixes

* **bot:** count one yt-dlp block breaker failure per play ([#2916](https://github.com/LucasSantana-Dev/Lucky/issues/2916)) ([56ee925](https://github.com/LucasSantana-Dev/Lucky/commit/56ee92501c786b2358abe072f8775b7cd80d3c50))
* **bot:** fill or reject a YouTube track with no title before play ([#2910](https://github.com/LucasSantana-Dev/Lucky/issues/2910)) ([bf5962e](https://github.com/LucasSantana-Dev/Lucky/commit/bf5962e5e26bd933bec700207b8191d8d31c8cb8))
* **bot:** honest stream failure copy and a kill-switch guardrail test ([#2914](https://github.com/LucasSantana-Dev/Lucky/issues/2914)) ([8b2a91c](https://github.com/LucasSantana-Dev/Lucky/commit/8b2a91c18dd00562ffccb970574a0e069d2223e1))
* **bot:** score soundcloud title without the trailing artist ([#2908](https://github.com/LucasSantana-Dev/Lucky/issues/2908)) ([4b3df3c](https://github.com/LucasSantana-Dev/Lucky/commit/4b3df3c6ef160e79330df38cef0502f7b0de665d))
* **frontend:** add cloudflareinsights.com to CSP connect-src ([#2884](https://github.com/LucasSantana-Dev/Lucky/issues/2884)) ([a47ccb2](https://github.com/LucasSantana-Dev/Lucky/commit/a47ccb24075c72ee4d36cd49a13ed337302b0b81))

## [2.63.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.63.2...v2.63.3) (2026-10-20)


### Bug Fixes

* **bot:** declare simple-ytdl-core, required by discord-player-youtubei 3.1.0 ([#2904](https://github.com/LucasSantana-Dev/Lucky/issues/2904)) ([09134e1](https://github.com/LucasSantana-Dev/Lucky/commit/09134e183c649a906185aa2430c6cf20998c1edc))
* **bot:** no skip after stream failure, discord-player advanced ([#2907](https://github.com/LucasSantana-Dev/Lucky/issues/2907)) ([7977957](https://github.com/LucasSantana-Dev/Lucky/commit/7977957b2eacdfcece77ea796cdba2c0ff09c9f3))
* **bot:** skip DRM-protected SoundCloud uploads without retries ([#2903](https://github.com/LucasSantana-Dev/Lucky/issues/2903)) ([3869b9d](https://github.com/LucasSantana-Dev/Lucky/commit/3869b9d7227537c56cf49f770909ade05bc5cfbc))
* **bot:** stop autoplay after 3 stream failures in a row with one message ([#2905](https://github.com/LucasSantana-Dev/Lucky/issues/2905)) ([4030154](https://github.com/LucasSantana-Dev/Lucky/commit/4030154fc6c6416ad79372927d22f7a931d2df6d))
* **shared:** keep the bot running when a queued play has no voice connection ([#2902](https://github.com/LucasSantana-Dev/Lucky/issues/2902)) ([e7d6475](https://github.com/LucasSantana-Dev/Lucky/commit/e7d6475e4212cc6e9c5dce1e8c1ed7a25aaeaeb9))

## [2.63.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.63.1...v2.63.2) (2026-10-19)


### Bug Fixes

* **backend:** abort discord redirect when session.save() fails ([#2883](https://github.com/LucasSantana-Dev/Lucky/issues/2883)) ([a591993](https://github.com/LucasSantana-Dev/Lucky/commit/a591993980ecc33372748172e99a3fbcaf96d937))
* **bot:** autoplay seed-similar finds the artist in YouTube-style titles ([#2899](https://github.com/LucasSantana-Dev/Lucky/issues/2899)) ([2dcb3cb](https://github.com/LucasSantana-Dev/Lucky/commit/2dcb3cbe68fb21a57dac005fa2751a59ef651232))
* **bot:** autoplay survives a Spotify outage, surface dead YouTube cookies and Spotify API errors ([#2895](https://github.com/LucasSantana-Dev/Lucky/issues/2895)) ([6b3f8e6](https://github.com/LucasSantana-Dev/Lucky/commit/6b3f8e6e3aff2982c3ffb2a2efeb2ec82b23f21a))
* **bot:** count every yt-dlp extraction failure in prometheus ([#2864](https://github.com/LucasSantana-Dev/Lucky/issues/2864)) ([#2886](https://github.com/LucasSantana-Dev/Lucky/issues/2886)) ([b2565cc](https://github.com/LucasSantana-Dev/Lucky/commit/b2565cc5ab5bfdf537abdb836e30a24f9c72202a))
* **bot:** dashboard play falls back to YouTube and SoundCloud when Spotify text search is empty ([#2898](https://github.com/LucasSantana-Dev/Lucky/issues/2898)) ([2f4ea5c](https://github.com/LucasSantana-Dev/Lucky/commit/2f4ea5cbbe4c1ae7df695877dd8e5bfc1ecaeace))
* **bot:** history replay fallback + cycle budget for empty pool ([#2870](https://github.com/LucasSantana-Dev/Lucky/issues/2870)) ([#2889](https://github.com/LucasSantana-Dev/Lucky/issues/2889)) ([a8674a5](https://github.com/LucasSantana-Dev/Lucky/commit/a8674a5eb6831e7b813af1f51bb3db2a0dbf4c8e))
* **bot:** keep comma names like Earth, Wind & Fire in the SoundCloud uploader check ([#2901](https://github.com/LucasSantana-Dev/Lucky/issues/2901)) ([aaf933f](https://github.com/LucasSantana-Dev/Lucky/commit/aaf933ff545b377312e902fa25a684856b13bbd0))
* **bot:** keep text searches on non-Spotify engines away from SpotifyExtractor ([#2896](https://github.com/LucasSantana-Dev/Lucky/issues/2896)) ([2817ea7](https://github.com/LucasSantana-Dev/Lucky/commit/2817ea7afce8b0d5de28349269f473800851f94b))
* **bot:** log recap tick outcomes and unusable play channels at info ([#2879](https://github.com/LucasSantana-Dev/Lucky/issues/2879)) ([1e0528d](https://github.com/LucasSantana-Dev/Lucky/commit/1e0528d4782f4507f2e293dfa2c3e7a178107d00))
* **bot:** SoundCloud fallback plays only uploads from the artist account ([#2900](https://github.com/LucasSantana-Dev/Lucky/issues/2900)) ([3c9e7e4](https://github.com/LucasSantana-Dev/Lucky/commit/3c9e7e44b3adf116a281ef2d34bf43769dcd6bf8))
* **bot:** stop calling Spotify while it answers 429, honor Retry-After ([#2897](https://github.com/LucasSantana-Dev/Lucky/issues/2897)) ([44f46df](https://github.com/LucasSantana-Dev/Lucky/commit/44f46df8e20c2082f86643817c88cfc4b6920798))
* **bot:** stop SoundCloud fallback from playing remixes and other artists' tracks ([#2894](https://github.com/LucasSantana-Dev/Lucky/issues/2894)) ([81f34bf](https://github.com/LucasSantana-Dev/Lucky/commit/81f34bfd86509ada5c06697c475264ecf3eff909))
* **deps:** bump discord-player-youtubei from 3.0.0-beta.4 to 3.1.0 ([#2795](https://github.com/LucasSantana-Dev/Lucky/issues/2795)) ([9392248](https://github.com/LucasSantana-Dev/Lucky/commit/9392248dc2801330f822a2e84a30ead1819faa32))
* **frontend:** music-first landing, add recap card ([#2890](https://github.com/LucasSantana-Dev/Lucky/issues/2890)) ([ab962a9](https://github.com/LucasSantana-Dev/Lucky/commit/ab962a92bd44045d60f868f0319c6e743262fd5e))

## [2.63.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.63.0...v2.63.1) (2026-10-18)


### Bug Fixes

* **bot:** resolve wave C code scanning alerts (bot, scripts, dangerfile) ([#2836](https://github.com/LucasSantana-Dev/Lucky/issues/2836)) ([8ac17bb](https://github.com/LucasSantana-Dev/Lucky/commit/8ac17bb6a31d18dd7e584fa965d1116abeca8757))

## [2.63.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.62.0...v2.63.0) (2026-10-18)


### Features

* **analytics:** activation funnel instrumentation ([#2854](https://github.com/LucasSantana-Dev/Lucky/issues/2854)) ([f6ffe20](https://github.com/LucasSantana-Dev/Lucky/commit/f6ffe204142e30cb54e8bc06cbff264c8a82dded))


### Bug Fixes

* **observability:** grafana-ro.sql refuses to run with empty or unset pw ([#2855](https://github.com/LucasSantana-Dev/Lucky/issues/2855)) ([30a6d77](https://github.com/LucasSantana-Dev/Lucky/commit/30a6d77c2c32f49e63b01779d105bd51d8456a36))
* **observability:** pin Lucky dashboards to the Lucky Postgres datasource ([#2856](https://github.com/LucasSantana-Dev/Lucky/issues/2856)) ([650997a](https://github.com/LucasSantana-Dev/Lucky/commit/650997ab147280b70af96d8a0927cdd78e5757bd))

## [2.62.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.61.0...v2.62.0) (2026-10-18)


### Features

* **growth:** attribute guild adds to a landing source ([#2851](https://github.com/LucasSantana-Dev/Lucky/issues/2851)) ([9677e48](https://github.com/LucasSantana-Dev/Lucky/commit/9677e4824b7f14021ab2d454bfe353d008039d6a))

## [2.61.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.60.0...v2.61.0) (2026-10-18)


### Features

* **bot:** register only music commands on the hosted bot ([#2848](https://github.com/LucasSantana-Dev/Lucky/issues/2848)) ([31773ca](https://github.com/LucasSantana-Dev/Lucky/commit/31773ca8ce3a8dc0c8d1490bf74d7c71d400381f))
* **bot:** turn the weekly recap on at a guild's first play ([#2849](https://github.com/LucasSantana-Dev/Lucky/issues/2849)) ([30b29d1](https://github.com/LucasSantana-Dev/Lucky/commit/30b29d15fa8fd05380d4d55aa87c50f45aba2ae9))


### Bug Fixes

* **shared:** cut lyrics suffix with exec instead of greedy regex ([#2842](https://github.com/LucasSantana-Dev/Lucky/issues/2842)) ([b00bb2e](https://github.com/LucasSantana-Dev/Lucky/commit/b00bb2e98dc270935506018f93290a2093f916d9))

## [2.60.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.59.7...v2.60.0) (2026-10-17)


### Features

* **observability:** YouTube-off trigger gauges in negocio dashboard ([#2797](https://github.com/LucasSantana-Dev/Lucky/issues/2797)) ([fa55a0c](https://github.com/LucasSantana-Dev/Lucky/commit/fa55a0c34f3ac1579a90f3140f5e779773e8459f))


### Bug Fixes

* **deps:** bump framer-motion from 13.4.6 to 14.0.0 ([#2794](https://github.com/LucasSantana-Dev/Lucky/issues/2794)) ([a0051fe](https://github.com/LucasSantana-Dev/Lucky/commit/a0051fe74551ae33d76bd450fd12db22c3fd22c8))
* **deps:** bump LucasSantana-Dev/.github/.github/workflows/claude-review.yml from b487626c2b3b3e089e98e0d358baad5bd6671513 to f534ac9dfb4ff1ffceebc209df38361882bd78a4 ([#2788](https://github.com/LucasSantana-Dev/Lucky/issues/2788)) ([11a2cd7](https://github.com/LucasSantana-Dev/Lucky/commit/11a2cd73007134ec3f7531b0db28b73f5e73e4bb))
* **deps:** bump LucasSantana-Dev/.github/.github/workflows/danger.yml from 404e45f1192956a5cf5c3652dbe3ffb75fad6ac1 to f534ac9dfb4ff1ffceebc209df38361882bd78a4 ([#2790](https://github.com/LucasSantana-Dev/Lucky/issues/2790)) ([efdb122](https://github.com/LucasSantana-Dev/Lucky/commit/efdb1220508a493dc2be5f934745d7d11182ee40))
* **deps:** bump LucasSantana-Dev/.github/.github/workflows/quality.yml from fa22667c1e0b6a5a27e7262c56b412db8b9f7c13 to f534ac9dfb4ff1ffceebc209df38361882bd78a4 ([#2789](https://github.com/LucasSantana-Dev/Lucky/issues/2789)) ([c81c785](https://github.com/LucasSantana-Dev/Lucky/commit/c81c785f479133b7dcd44caf6e22b1fcd9c1a91e))
* **deps:** bump the minor-patch group across 1 directory with 51 updates ([#2834](https://github.com/LucasSantana-Dev/Lucky/issues/2834)) ([f9acbf9](https://github.com/LucasSantana-Dev/Lucky/commit/f9acbf994f18247050910cf4143fb0bd2c593dda))
* **deps:** bump the minor-patch group across 1 directory with 6 updates ([#2831](https://github.com/LucasSantana-Dev/Lucky/issues/2831)) ([f8fd1a8](https://github.com/LucasSantana-Dev/Lucky/commit/f8fd1a82d6397e4fb0e4f83939514eb7cb6e3241))
* **deps:** bump vulnerable dev-only transitive packages ([#2839](https://github.com/LucasSantana-Dev/Lucky/issues/2839)) ([e1b1a4b](https://github.com/LucasSantana-Dev/Lucky/commit/e1b1a4b8ebadcae15916504df102b6b1e54142d9))
* **deps:** bump youtube-dl-exec from 3.1.15 to 3.1.17 ([#2793](https://github.com/LucasSantana-Dev/Lucky/issues/2793)) ([e18bfc4](https://github.com/LucasSantana-Dev/Lucky/commit/e18bfc448c24ee0e7392839829a929eb95328891))
* **frontend:** clear code scanning alerts in packages/frontend ([#2838](https://github.com/LucasSantana-Dev/Lucky/issues/2838)) ([92f1147](https://github.com/LucasSantana-Dev/Lucky/commit/92f1147df6057cad76852cdfe55de0fc2257bcc4))
* **security:** close infra code scanning alerts ([#2835](https://github.com/LucasSantana-Dev/Lucky/issues/2835)) ([84f45a4](https://github.com/LucasSantana-Dev/Lucky/commit/84f45a40a821f32818f3d06f8bc389b8fe45766c))
* **security:** resolve backend and shared code scanning alerts ([#2837](https://github.com/LucasSantana-Dev/Lucky/issues/2837)) ([8a6b378](https://github.com/LucasSantana-Dev/Lucky/commit/8a6b37893d2c2fc866c72d4934a2f9ed2ba84695))


### Performance Improvements

* **bot:** spotify source cache + background prefetch ([#2799](https://github.com/LucasSantana-Dev/Lucky/issues/2799)) ([89e2e85](https://github.com/LucasSantana-Dev/Lucky/commit/89e2e853e8d77589b820832ce38304aeeb239e92))
* **bot:** time budgets for ytsearch and SoundCloud ([#2800](https://github.com/LucasSantana-Dev/Lucky/issues/2800)) ([6d4b2fd](https://github.com/LucasSantana-Dev/Lucky/commit/6d4b2fdb93b7a868ae5f456cac7b2dc90de3478e))

## [2.59.7](https://github.com/LucasSantana-Dev/Lucky/compare/v2.59.6...v2.59.7) (2026-10-15)


### Bug Fixes

* match accented artist keys for block and prefer ([#2829](https://github.com/LucasSantana-Dev/Lucky/issues/2829)) ([802a951](https://github.com/LucasSantana-Dev/Lucky/commit/802a9515621e9f10a1d2e9b460e11ae3ec242402))

## [2.59.6](https://github.com/LucasSantana-Dev/Lucky/compare/v2.59.5...v2.59.6) (2026-10-15)


### Bug Fixes

* **bot:** compare autoplay artists on the primary credit ([#2826](https://github.com/LucasSantana-Dev/Lucky/issues/2826)) ([4aa7116](https://github.com/LucasSantana-Dev/Lucky/commit/4aa7116cc8173e13c05b103009c26fcae9c48833))
* **bot:** demote unrequested remixes in autoplay scoring ([#2825](https://github.com/LucasSantana-Dev/Lucky/issues/2825)) ([f8595f8](https://github.com/LucasSantana-Dev/Lucky/commit/f8595f873ee093b82c4b0b862ae5c4b63681849c))
* **bot:** spread track votes to the artist in autoplay scoring ([#2827](https://github.com/LucasSantana-Dev/Lucky/issues/2827)) ([2f04769](https://github.com/LucasSantana-Dev/Lucky/commit/2f04769dc95c87b4cc04779fb8fd1d73e7cec306))

## [2.59.5](https://github.com/LucasSantana-Dev/Lucky/compare/v2.59.4...v2.59.5) (2026-10-15)


### Bug Fixes

* **bot:** read spotify " - X Remix" suffix as a requested version ([#2823](https://github.com/LucasSantana-Dev/Lucky/issues/2823)) ([8f0272c](https://github.com/LucasSantana-Dev/Lucky/commit/8f0272c08301e8b361d9a2c6d90c5da70a3121a1))

## [2.59.4](https://github.com/LucasSantana-Dev/Lucky/compare/v2.59.3...v2.59.4) (2026-10-15)


### Bug Fixes

* **bot:** validate youtube search hits before streaming spotify tracks ([#2821](https://github.com/LucasSantana-Dev/Lucky/issues/2821)) ([13de588](https://github.com/LucasSantana-Dev/Lucky/commit/13de588b14dd61a97bb934e4b26a5e78d4390649))

## [2.59.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.59.2...v2.59.3) (2026-10-14)


### Bug Fixes

* **bot:** run yt-dlp from the temp dir so HLS fragments are writable ([#2819](https://github.com/LucasSantana-Dev/Lucky/issues/2819)) ([f9aaafb](https://github.com/LucasSantana-Dev/Lucky/commit/f9aaafb39b23b295dab8fcedd3318efbab51377e))

## [2.59.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.59.1...v2.59.2) (2026-10-14)


### Bug Fixes

* **bot:** stream SoundCloud fallback matches through yt-dlp ([#2817](https://github.com/LucasSantana-Dev/Lucky/issues/2817)) ([51a2c94](https://github.com/LucasSantana-Dev/Lucky/commit/51a2c94d25fc6ef6efc73745b30deedb2e484f3e))

## [2.59.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.59.0...v2.59.1) (2026-10-14)


### Bug Fixes

* **bot:** log reported exhausted plays at warn level ([#2815](https://github.com/LucasSantana-Dev/Lucky/issues/2815)) ([010274d](https://github.com/LucasSantana-Dev/Lucky/commit/010274d7569ec9e1cc797c7309244a5db6000fbc))
* **bot:** report Top.gg stats failures only after 3 in a row ([#2814](https://github.com/LucasSantana-Dev/Lucky/issues/2814)) ([b369bea](https://github.com/LucasSantana-Dev/Lucky/commit/b369beab90d7a76f6e685af0b11d5347f18405b8))

## [2.59.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.12...v2.59.0) (2026-10-14)


### Features

* **bot:** localized welcome embed with recap cta ([#2785](https://github.com/LucasSantana-Dev/Lucky/issues/2785)) ([347b035](https://github.com/LucasSantana-Dev/Lucky/commit/347b035d41a436f66df66504a2abbc99193b8910))


### Bug Fixes

* **analytics:** fix play outcome recording and isPlaylist flag ([#2796](https://github.com/LucasSantana-Dev/Lucky/issues/2796)) ([b13865c](https://github.com/LucasSantana-Dev/Lucky/commit/b13865cf132d1609d094babe8bb48e0a986f8262))
* **backend:** send replayed OAuth callbacks on a logged-in session to the dashboard ([#2809](https://github.com/LucasSantana-Dev/Lucky/issues/2809)) ([a21017c](https://github.com/LucasSantana-Dev/Lucky/commit/a21017c0fc621029d8530b03dcf4320849c73242))
* **backend:** serve stale popular artists while refreshing ([#2812](https://github.com/LucasSantana-Dev/Lucky/issues/2812)) ([81d46a1](https://github.com/LucasSantana-Dev/Lucky/commit/81d46a123f3ed93b666e044aaf787de890d07583))
* **security:** allow track cover art and the Cloudflare beacon in the CSP ([#2810](https://github.com/LucasSantana-Dev/Lucky/issues/2810)) ([815d642](https://github.com/LucasSantana-Dev/Lucky/commit/815d64278b37e6cc7044c0af053626b60ee329e5))

## [2.58.12](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.11...v2.58.12) (2026-10-13)


### Bug Fixes

* **observability:** skip the duplicate Sentry exception for an already reported exhausted play ([#2807](https://github.com/LucasSantana-Dev/Lucky/issues/2807)) ([87e3005](https://github.com/LucasSantana-Dev/Lucky/commit/87e3005d8fde411c9b58a074cc7723c16db99a7d))

## [2.58.11](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.10...v2.58.11) (2026-10-13)


### Bug Fixes

* **bot:** fold accents when matching SoundCloud results ([#2803](https://github.com/LucasSantana-Dev/Lucky/issues/2803)) ([bf0819b](https://github.com/LucasSantana-Dev/Lucky/commit/bf0819bbb4c36f45bfb66a46a81e0608b80a0b55))
* **bot:** make the session snapshot save atomic per guild ([#2805](https://github.com/LucasSantana-Dev/Lucky/issues/2805)) ([f3f5140](https://github.com/LucasSantana-Dev/Lucky/commit/f3f51401a5096aacff7a8aed0373f3d2aade3935))
* **bot:** retry an empty YouTube search without the official audio suffix ([#2804](https://github.com/LucasSantana-Dev/Lucky/issues/2804)) ([ae4a962](https://github.com/LucasSantana-Dev/Lucky/commit/ae4a9622b157698b11ec5b1cca976704e790386f))
* **bot:** retry yt-dlp once on a per-request 403 ([#2802](https://github.com/LucasSantana-Dev/Lucky/issues/2802)) ([26804df](https://github.com/LucasSantana-Dev/Lucky/commit/26804dfa21985c03e27712daf23f4b23b844b1c2))
* **observability:** send one Sentry event per failed play, breadcrumbs per stage ([#2801](https://github.com/LucasSantana-Dev/Lucky/issues/2801)) ([ff63cef](https://github.com/LucasSantana-Dev/Lucky/commit/ff63cef2da5a5a97df98645f42dfa83116fe1d7a))

## [2.58.10](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.9...v2.58.10) (2026-10-13)


### Bug Fixes

* **bot:** remove perk promises from /voterewards ([#2782](https://github.com/LucasSantana-Dev/Lucky/issues/2782)) ([ab11688](https://github.com/LucasSantana-Dev/Lucky/commit/ab1168893de70b89c725071e1fb0233094cc2e36))
* **observability:** feed 403 and bot-check into degradation gauge ([#2779](https://github.com/LucasSantana-Dev/Lucky/issues/2779)) ([fe3a606](https://github.com/LucasSantana-Dev/Lucky/commit/fe3a606b5eb573e833decabb34193d3d64e640c5))

## [2.58.9](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.8...v2.58.9) (2026-10-09)


### Bug Fixes

* **bot:** skip history and scrobble for tracks whose stream never started ([#2777](https://github.com/LucasSantana-Dev/Lucky/issues/2777)) ([58d6355](https://github.com/LucasSantana-Dev/Lucky/commit/58d63555d2f1eef340f06cf808df4e4ae4b12a37))

## [2.58.8](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.7...v2.58.8) (2026-10-08)


### Bug Fixes

* **bot:** record the interrupted play on stop from the last started track ([#2776](https://github.com/LucasSantana-Dev/Lucky/issues/2776)) ([fb35e53](https://github.com/LucasSantana-Dev/Lucky/commit/fb35e5312df768aeb85cd7e750de39ae3b3582ae))

## [2.58.7](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.6...v2.58.7) (2026-10-08)


### Bug Fixes

* **bot:** record track history on stop and disconnect, gate last.fm scrobbles ([#2773](https://github.com/LucasSantana-Dev/Lucky/issues/2773)) ([c84dcff](https://github.com/LucasSantana-Dev/Lucky/commit/c84dcffb0dc905b23a4d0f710831cf0ec0b80a66))

## [2.58.6](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.5...v2.58.6) (2026-10-08)


### Bug Fixes

* **bot:** reply to /play after search and report total start failure ([#2770](https://github.com/LucasSantana-Dev/Lucky/issues/2770)) ([f995633](https://github.com/LucasSantana-Dev/Lucky/commit/f9956336b1c1b0ad81edf441d41ff33873e02295))

## [2.58.5](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.4...v2.58.5) (2026-10-08)


### Bug Fixes

* **bot:** track feedback for every user, ask after skipping autoplay ([#2769](https://github.com/LucasSantana-Dev/Lucky/issues/2769)) ([68503ff](https://github.com/LucasSantana-Dev/Lucky/commit/68503ff9f3018d15251bdd0f5c233e8489252dd0))


### Performance Improvements

* **docker:** keep npm layers cached across release commits ([#2767](https://github.com/LucasSantana-Dev/Lucky/issues/2767)) ([7c649c8](https://github.com/LucasSantana-Dev/Lucky/commit/7c649c839a59e1f7bc052008bc5747facd059718))

## [2.58.4](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.3...v2.58.4) (2026-10-08)


### Performance Improvements

* **bot:** run the stream bridge once per track, spotify straight to it ([#2761](https://github.com/LucasSantana-Dev/Lucky/issues/2761)) ([3b6a895](https://github.com/LucasSantana-Dev/Lucky/commit/3b6a895f4a29b11ee7ad9c3817eabfc90309b5d7))
* **ci:** stop deleting preinstalled toolchains before docker builds ([#2762](https://github.com/LucasSantana-Dev/Lucky/issues/2762)) ([3542081](https://github.com/LucasSantana-Dev/Lucky/commit/35420817b8402b3d8e337b91b8926cf4c481c158))

## [2.58.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.2...v2.58.3) (2026-10-08)


### Performance Improvements

* **bot:** measure /play time per stage before optimizing ([#2735](https://github.com/LucasSantana-Dev/Lucky/issues/2735)) ([f78cd88](https://github.com/LucasSantana-Dev/Lucky/commit/f78cd88d2733d76ce117824968f6eef5a4a31029))

## [2.58.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.1...v2.58.2) (2026-10-08)


### Bug Fixes

* **observability:** loki top lists and sentry total in grafana ([#2733](https://github.com/LucasSantana-Dev/Lucky/issues/2733)) ([62405fa](https://github.com/LucasSantana-Dev/Lucky/commit/62405fa849dfcf5c583cf9e93384e9b4a1e5b639))
* **observability:** recap alert rules loadable by the homelab ([#2732](https://github.com/LucasSantana-Dev/Lucky/issues/2732)) ([f941e93](https://github.com/LucasSantana-Dev/Lucky/commit/f941e93b6810394c042896e0b845ef0ffa5a6b02))

## [2.58.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.58.0...v2.58.1) (2026-10-08)


### Bug Fixes

* **observability:** dashboard panels empty in the live grafana ([#2730](https://github.com/LucasSantana-Dev/Lucky/issues/2730)) ([a7cb2b6](https://github.com/LucasSantana-Dev/Lucky/commit/a7cb2b63492c69826fb54b4b336d8dd558ea7b79))
* **observability:** grafana dashboards mount and joined-only guild gauge ([#2728](https://github.com/LucasSantana-Dev/Lucky/issues/2728)) ([7265031](https://github.com/LucasSantana-Dev/Lucky/commit/7265031139883f2f077305b62bfcd5faff30e234))

## [2.58.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.57.0...v2.58.0) (2026-10-08)


### Features

* **observability:** business, errors and system grafana dashboards ([#2724](https://github.com/LucasSantana-Dev/Lucky/issues/2724)) ([34e2b31](https://github.com/LucasSantana-Dev/Lucky/commit/34e2b311662a1c2ffb75a0598142fe6859821d7a))


### Bug Fixes

* **deps:** bump @sentry/react from 10.73.0 to 11.1.0 ([#2585](https://github.com/LucasSantana-Dev/Lucky/issues/2585)) ([194f824](https://github.com/LucasSantana-Dev/Lucky/commit/194f82438f913b98437005225174cbe4fd60cd56))

## [2.57.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.56.0...v2.57.0) (2026-10-08)


### Features

* drop dashboard surfaces for removed message content features ([#2720](https://github.com/LucasSantana-Dev/Lucky/issues/2720)) ([68a0f0e](https://github.com/LucasSantana-Dev/Lucky/commit/68a0f0e831b4c28aab3bd9d3529e1af5632583b9))

## [2.56.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.55.0...v2.56.0) (2026-10-08)


### Features

* **bot:** drop the message content intent and dependent features ([#2717](https://github.com/LucasSantana-Dev/Lucky/issues/2717)) ([ba9b32d](https://github.com/LucasSantana-Dev/Lucky/commit/ba9b32d53293160ac3be4903a54c4bbb50046069))

## [2.55.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.54.0...v2.55.0) (2026-10-08)


### Features

* **brand:** retro maneki identity in edo purple with a custom wordmark ([#2711](https://github.com/LucasSantana-Dev/Lucky/issues/2711)) ([9156458](https://github.com/LucasSantana-Dev/Lucky/commit/915645861ac9b37010b38da078cf9286d2e0bf66))
* **render:** redraw the recap card in the retro maneki brand ([#2713](https://github.com/LucasSantana-Dev/Lucky/issues/2713)) ([a6c64a6](https://github.com/LucasSantana-Dev/Lucky/commit/a6c64a6d3086fa54192ac0fd909fe09b449454b2))


### Bug Fixes

* **bot:** listen on the client ready event discord.js v15 keeps ([#2676](https://github.com/LucasSantana-Dev/Lucky/issues/2676)) ([3a744ca](https://github.com/LucasSantana-Dev/Lucky/commit/3a744cac9305baa3bcf65ff3c5d09b1d66d8bb2d))
* **bot:** stop yt-dlp 403s slowing /play (cookies only on sign-in) ([#2663](https://github.com/LucasSantana-Dev/Lucky/issues/2663)) ([56b471b](https://github.com/LucasSantana-Dev/Lucky/commit/56b471b4a341decb5e7d2c3d7ee25b496f637810))
* **deploy:** re-exec deploy.sh after checkout sync when the script changed ([#2709](https://github.com/LucasSantana-Dev/Lucky/issues/2709)) ([c381eb9](https://github.com/LucasSantana-Dev/Lucky/commit/c381eb947be2fe88815323b4feb0f0ce92d3e24c))
* **docker:** probe the backend health route instead of an admin route ([#2677](https://github.com/LucasSantana-Dev/Lucky/issues/2677)) ([ff51168](https://github.com/LucasSantana-Dev/Lucky/commit/ff511687e9f016cae81b2dceaa3c01f2da0a8b2b))

## [2.54.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.53.0...v2.54.0) (2026-10-07)


### Features

* **bot:** recap card counter, render scrape and alerts ([#2704](https://github.com/LucasSantana-Dev/Lucky/issues/2704)) ([09fda46](https://github.com/LucasSantana-Dev/Lucky/commit/09fda463eb2255711149e47edc7677aa07d8f5d0))


### Bug Fixes

* **ci:** keep the release image build out of the cancel-in-progress group ([#2706](https://github.com/LucasSantana-Dev/Lucky/issues/2706)) ([2012ee4](https://github.com/LucasSantana-Dev/Lucky/commit/2012ee4aeef07e068a274419b7c661d4b3713452))

## [2.53.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.52.0...v2.53.0) (2026-10-07)


### Features

* **bot:** post the weekly recap as a lucky-render image card ([#2703](https://github.com/LucasSantana-Dev/Lucky/issues/2703)) ([20bbe95](https://github.com/LucasSantana-Dev/Lucky/commit/20bbe95315b38e1959555ca0aa5c5e04129de959))
* **render:** lucky-render rust sidecar for the weekly recap card ([#2699](https://github.com/LucasSantana-Dev/Lucky/issues/2699)) ([50241c7](https://github.com/LucasSantana-Dev/Lucky/commit/50241c73555e4cbed5c8ec1a3d99467b05f5cdab))


### Bug Fixes

* **shared:** record the thumbnail in track history ([#2701](https://github.com/LucasSantana-Dev/Lucky/issues/2701)) ([98677ba](https://github.com/LucasSantana-Dev/Lucky/commit/98677baecc3e1bbfa6b98e164c0bac21f4797502))

## [2.52.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.51.3...v2.52.0) (2026-10-07)


### Features

* **bot:** opt-in weekly recap posted every sunday 18:00 utc ([#2681](https://github.com/LucasSantana-Dev/Lucky/issues/2681)) ([196d984](https://github.com/LucasSantana-Dev/Lucky/commit/196d984207836fe08a7b1f3975c4257121dba89d))
* **bot:** thumbs buttons on the now-playing message ([#2687](https://github.com/LucasSantana-Dev/Lucky/issues/2687)) ([d1d8d90](https://github.com/LucasSantana-Dev/Lucky/commit/d1d8d901b6565783d2b2df76fbb5f34f60c6950c))
* **brand:** purple and gold neon identity with wordmarks by use ([#2689](https://github.com/LucasSantana-Dev/Lucky/issues/2689)) ([4df6416](https://github.com/LucasSantana-Dev/Lucky/commit/4df6416dfb342c5150eb475908eaea24227ef82e))
* **shared:** weekly recap aggregate over an untrimmed track history ([#2679](https://github.com/LucasSantana-Dev/Lucky/issues/2679)) ([fc4dff5](https://github.com/LucasSantana-Dev/Lucky/commit/fc4dff5d18b3d53e7c4ee27adb78e30429d77aac))


### Bug Fixes

* **api:** stop roles/manage handlers leaking internal error text ([#2661](https://github.com/LucasSantana-Dev/Lucky/issues/2661)) ([4879e0c](https://github.com/LucasSantana-Dev/Lucky/commit/4879e0c37e531f0cee5528b2602c80bc4a091788))
* **bot:** record skips and seconds played in track history ([#2668](https://github.com/LucasSantana-Dev/Lucky/issues/2668)) ([451f848](https://github.com/LucasSantana-Dev/Lucky/commit/451f84834df68895df7ad2fa7e454e31c0122867))
* **bot:** stop autoplay writing track history when it queues a pick ([#2680](https://github.com/LucasSantana-Dev/Lucky/issues/2680)) ([2982347](https://github.com/LucasSantana-Dev/Lucky/commit/2982347127462d1cc093279fcf2f486102395459))
* **shared:** rank recap top lists by non-skipped plays ([#2691](https://github.com/LucasSantana-Dev/Lucky/issues/2691)) ([a59ba71](https://github.com/LucasSantana-Dev/Lucky/commit/a59ba71fc692da5ad1e237c196401158ee7ee41f))

## [2.51.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.51.2...v2.51.3) (2026-10-07)


### Bug Fixes

* **api:** scope module settings writes to the module's own columns ([#2660](https://github.com/LucasSantana-Dev/Lucky/issues/2660)) ([8011456](https://github.com/LucasSantana-Dev/Lucky/commit/80114560f08b2dbf1207ad06d22660937c295fef))
* **deps:** bump @sentry/node from 10.73.0 to 11.0.0 ([#2583](https://github.com/LucasSantana-Dev/Lucky/issues/2583)) ([6e6f609](https://github.com/LucasSantana-Dev/Lucky/commit/6e6f609089c2247defb36efa03dc95a4b25ea2b6))
* **deps:** bump dotenv from 17.4.2 to 18.0.4 ([#2584](https://github.com/LucasSantana-Dev/Lucky/issues/2584)) ([6259a76](https://github.com/LucasSantana-Dev/Lucky/commit/6259a761827ebf3fd6f138bff4a2be95b9708bd9))
* **deps:** bump the minor-patch group across 1 directory with 9 updates ([#2613](https://github.com/LucasSantana-Dev/Lucky/issues/2613)) ([4b2a431](https://github.com/LucasSantana-Dev/Lucky/commit/4b2a43175d3bc29e4ca32cb755de930ac9dd85c3))
* **shared:** never treat the guild id ([@everyone](https://github.com/everyone)) as a moderation role ([#2659](https://github.com/LucasSantana-Dev/Lucky/issues/2659)) ([ccec425](https://github.com/LucasSantana-Dev/Lucky/commit/ccec425e7450a3e3c33a96cb85fe61e7216cc9ee))

## [2.51.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.51.1...v2.51.2) (2026-10-04)


### Bug Fixes

* **frontend:** read username on moderation cases ([#2639](https://github.com/LucasSantana-Dev/Lucky/issues/2639)) ([b163ed6](https://github.com/LucasSantana-Dev/Lucky/commit/b163ed617108b69e72e2fc8ce4e32ea8364dc5ea))

## [2.51.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.51.0...v2.51.1) (2026-10-04)


### Bug Fixes

* **backend:** return 500 when settings or history writes fail ([#2638](https://github.com/LucasSantana-Dev/Lucky/issues/2638)) ([5de9459](https://github.com/LucasSantana-Dev/Lucky/commit/5de94596b497ece26ecc2256ff14d7d1713c6094))
* **backend:** validate moderation ids and stop leaking reaction role errors ([#2633](https://github.com/LucasSantana-Dev/Lucky/issues/2633)) ([69603a1](https://github.com/LucasSantana-Dev/Lucky/commit/69603a17ab3ceb0b5259ff5b081ea79a972898a1))
* **frontend:** disable server settings inputs for view-only users ([#2635](https://github.com/LucasSantana-Dev/Lucky/issues/2635)) ([3073a4f](https://github.com/LucasSantana-Dev/Lucky/commit/3073a4fff1cfacb3a85dc2891221cddaf71b5565))

## [2.51.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.50.0...v2.51.0) (2026-10-04)


### Features

* **bot:** record command events for button and select interactions ([#2628](https://github.com/LucasSantana-Dev/Lucky/issues/2628)) ([dd51538](https://github.com/LucasSantana-Dev/Lucky/commit/dd515388827b3dc84b2beb7eeac7b5df59db0328))


### Bug Fixes

* **bot:** show reminder time as a localized timestamp ([#2624](https://github.com/LucasSantana-Dev/Lucky/issues/2624)) ([baa871d](https://github.com/LucasSantana-Dev/Lucky/commit/baa871d9a366659a93788aad1f66993ecb7e84c9))
* **i18n:** translate the auto-moderation page ([#2627](https://github.com/LucasSantana-Dev/Lucky/issues/2627)) ([620f2b0](https://github.com/LucasSantana-Dev/Lucky/commit/620f2b0967de3b4a9b6bf44367cc602baa79608b))

## [2.50.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.49.0...v2.50.0) (2026-10-03)


### Features

* **dashboard:** channel and role pickers for levels and starboard ([#2617](https://github.com/LucasSantana-Dev/Lucky/issues/2617)) ([14206ad](https://github.com/LucasSantana-Dev/Lucky/commit/14206adef4fbc8b9b87f19d9e7bc6962278ae5b7))


### Bug Fixes

* **bot:** stop reminders after leaving the server ([#2621](https://github.com/LucasSantana-Dev/Lucky/issues/2621)) ([22ba819](https://github.com/LucasSantana-Dev/Lucky/commit/22ba8193bf8a62e032e1d9037d35ea9e220b0369))
* **i18n:** translate hardcoded automation, config and auth strings ([#2616](https://github.com/LucasSantana-Dev/Lucky/issues/2616)) ([74df64e](https://github.com/LucasSantana-Dev/Lucky/commit/74df64e4e426d3e0cae5e325669a1f3dd05051dc))

## [2.49.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.48.0...v2.49.0) (2026-10-03)


### Features

* **bot:** record command events with a buffered writer ([#2612](https://github.com/LucasSantana-Dev/Lucky/issues/2612)) ([deb77b7](https://github.com/LucasSantana-Dev/Lucky/commit/deb77b7972eb7cf4c5975a4c848fb491d0ad9e5c))


### Bug Fixes

* **bot:** wire the autoplay audit collector into replenish passes ([#2607](https://github.com/LucasSantana-Dev/Lucky/issues/2607)) ([956e98b](https://github.com/LucasSantana-Dev/Lucky/commit/956e98bb82f427f1ae3fb40c93c65114f03f1369))

## [2.48.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.47.10...v2.48.0) (2026-10-02)


### Features

* **dashboard:** add moderation settings page ([#2601](https://github.com/LucasSantana-Dev/Lucky/issues/2601)) ([8d0a6db](https://github.com/LucasSantana-Dev/Lucky/commit/8d0a6dbe9c8c114a0263234a411b7a83c86555dd))
* **dashboard:** warn when a role is above the bot highest role ([#2602](https://github.com/LucasSantana-Dev/Lucky/issues/2602)) ([7ffeae3](https://github.com/LucasSantana-Dev/Lucky/commit/7ffeae3ecf35ceae746e188d7a5ad6e09a373038))


### Bug Fixes

* **frontend:** show spotify and last.fm link results ([#2605](https://github.com/LucasSantana-Dev/Lucky/issues/2605)) ([0b49b25](https://github.com/LucasSantana-Dev/Lucky/commit/0b49b25409a90a429bd53ab4eaa0b2ad4cf26860))


### Performance Improvements

* **frontend:** lazy load the changelog and check frontend locale parity ([#2606](https://github.com/LucasSantana-Dev/Lucky/issues/2606)) ([2bc662c](https://github.com/LucasSantana-Dev/Lucky/commit/2bc662ca5ffe6ec3b08d6ff727a5638f6029ada6))

## [2.47.10](https://github.com/LucasSantana-Dev/Lucky/compare/v2.47.9...v2.47.10) (2026-10-02)


### Bug Fixes

* **dashboard:** confirm batch cancel and twitch remove, page batch jobs ([#2599](https://github.com/LucasSantana-Dev/Lucky/issues/2599)) ([356abcf](https://github.com/LucasSantana-Dev/Lucky/commit/356abcf8ef38097840ed8556234bd85e264ae3e6))
* **frontend:** add 404 page, nav entries and admin support guard ([#2593](https://github.com/LucasSantana-Dev/Lucky/issues/2593)) ([19b157c](https://github.com/LucasSantana-Dev/Lucky/commit/19b157cd9c5eba93f68111b725b378f2d62c217e))
* **frontend:** add route error boundary and support seo meta ([#2598](https://github.com/LucasSantana-Dev/Lucky/issues/2598)) ([64a36be](https://github.com/LucasSantana-Dev/Lucky/commit/64a36be7301ab1d84d02a9f3758919b2b3a8548c))
* **frontend:** fix nested buttons, show role errors, gate settings save ([#2596](https://github.com/LucasSantana-Dev/Lucky/issues/2596)) ([139782d](https://github.com/LucasSantana-Dev/Lucky/commit/139782d9456ab7f2104eec444ed7c556f91ef47f))

## [2.47.9](https://github.com/LucasSantana-Dev/Lucky/compare/v2.47.8...v2.47.9) (2026-10-02)


### Bug Fixes

* **api:** rate limit reaction role delete ([#2592](https://github.com/LucasSantana-Dev/Lucky/issues/2592)) ([f534549](https://github.com/LucasSantana-Dev/Lucky/commit/f534549ef1a8a8b2b3ad637bddcf1a0f308abf26))
* **api:** return 403 on cors reject and limit reaction role create ([#2591](https://github.com/LucasSantana-Dev/Lucky/issues/2591)) ([53ff48c](https://github.com/LucasSantana-Dev/Lucky/commit/53ff48c4c728de9cd9813a16798fe5e2d0bf1fc0))
* **frontend:** add the hsts header and run the danger job on node 22 ([#2588](https://github.com/LucasSantana-Dev/Lucky/issues/2588)) ([63d6265](https://github.com/LucasSantana-Dev/Lucky/commit/63d6265dde8a5429caaad0e71194098c19e7cf42))
* **frontend:** move the last off-token focus colors to lucky-focus ([#2578](https://github.com/LucasSantana-Dev/Lucky/issues/2578)) ([7a0c41e](https://github.com/LucasSantana-Dev/Lucky/commit/7a0c41e57dcfe8fa15f5b677549cfbb4e3629449))
* **frontend:** use focus-visible on the badge ring and point smoke docs at the api host ([#2587](https://github.com/LucasSantana-Dev/Lucky/issues/2587)) ([c473e09](https://github.com/LucasSantana-Dev/Lucky/commit/c473e09831d1c0d421170dad60cb151dd8e90dc4))

## [2.47.8](https://github.com/LucasSantana-Dev/Lucky/compare/v2.47.7...v2.47.8) (2026-10-01)


### Bug Fixes

* **frontend:** add space between the login header and its card ([#2569](https://github.com/LucasSantana-Dev/Lucky/issues/2569)) ([c260e3e](https://github.com/LucasSantana-Dev/Lucky/commit/c260e3e561f0cf984abce6bacbd264a3e7f85166))
* **frontend:** make the shared focus shadow opaque ([#2567](https://github.com/LucasSantana-Dev/Lucky/issues/2567)) ([7d97b5a](https://github.com/LucasSantana-Dev/Lucky/commit/7d97b5ad35be3e844781050002843058f489fc72))
* **frontend:** point the shadcn ring color at the focus token ([#2570](https://github.com/LucasSantana-Dev/Lucky/issues/2570)) ([7315876](https://github.com/LucasSantana-Dev/Lucky/commit/7315876f4ede039f43c4557c6f9c5b901f8ad546))
* **frontend:** widen 1px focus rings to 2px ([#2572](https://github.com/LucasSantana-Dev/Lucky/issues/2572)) ([f37b659](https://github.com/LucasSantana-Dev/Lucky/commit/f37b659e0e0c1f35fbe2ff1d8e3a1f3c4886ebc2))

## [2.47.7](https://github.com/LucasSantana-Dev/Lucky/compare/v2.47.6...v2.47.7) (2026-10-01)


### Bug Fixes

* **frontend:** raise muted text tokens to wcag aa contrast ([#2546](https://github.com/LucasSantana-Dev/Lucky/issues/2546)) ([9543ab5](https://github.com/LucasSantana-Dev/Lucky/commit/9543ab5e30867be9d55c67e44a8fad4b5d812598))
* **frontend:** use lighter pink for brand text to meet wcag aa ([#2553](https://github.com/LucasSantana-Dev/Lucky/issues/2553)) ([8d77a58](https://github.com/LucasSantana-Dev/Lucky/commit/8d77a58c3798d8fa88efd16a87a2d6498a229f7b))

## [2.47.6](https://github.com/LucasSantana-Dev/Lucky/compare/v2.47.5...v2.47.6) (2026-10-01)


### Bug Fixes

* **bot:** harden twitch eventsub reconnect ([#2540](https://github.com/LucasSantana-Dev/Lucky/issues/2540)) ([4a88de3](https://github.com/LucasSantana-Dev/Lucky/commit/4a88de3729973d135abaa9ff84d975c706841b26))
* **deps:** bump ip-address and fast-uri overrides past open CVEs ([#2543](https://github.com/LucasSantana-Dev/Lucky/issues/2543)) ([e2d945b](https://github.com/LucasSantana-Dev/Lucky/commit/e2d945b32c59ca8254ed81f08d7a89e4aa0f6468))

## [2.47.5](https://github.com/LucasSantana-Dev/Lucky/compare/v2.47.4...v2.47.5) (2026-10-01)


### Bug Fixes

* **frontend:** confirm before clearing track history ([#2527](https://github.com/LucasSantana-Dev/Lucky/issues/2527)) ([0941b70](https://github.com/LucasSantana-Dev/Lucky/commit/0941b700154483acd0771c239fcf7f725c0e0941))
* **frontend:** show sidebar focus ring and clear mobile menu button ([#2529](https://github.com/LucasSantana-Dev/Lucky/issues/2529)) ([74dcdac](https://github.com/LucasSantana-Dev/Lucky/commit/74dcdac6bcae179ac578e3e22a3f54aa9a8b609f))
* **frontend:** stop nesting buttons in artist tile ([#2528](https://github.com/LucasSantana-Dev/Lucky/issues/2528)) ([0814e7e](https://github.com/LucasSantana-Dev/Lucky/commit/0814e7e7fe90c68fdbc1f5393ddb28dc03cd5782))
* **shared:** make rate limit check and increment atomic ([#2532](https://github.com/LucasSantana-Dev/Lucky/issues/2532)) ([68e3092](https://github.com/LucasSantana-Dev/Lucky/commit/68e3092244f9d0b5620765a0c669a998b7b96ac3))

## [2.47.4](https://github.com/LucasSantana-Dev/Lucky/compare/v2.47.3...v2.47.4) (2026-10-01)


### Bug Fixes

* **bot:** read the most recent history tracks in session mood ([#2521](https://github.com/LucasSantana-Dev/Lucky/issues/2521)) ([2a3e5fc](https://github.com/LucasSantana-Dev/Lucky/commit/2a3e5fc7abb0cafdb2993d0d846c899398b3dd8d))

## [2.47.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.47.2...v2.47.3) (2026-09-30)


### Bug Fixes

* **bot:** detect session genre families from the 10 most recent tracks ([#2519](https://github.com/LucasSantana-Dev/Lucky/issues/2519)) ([4be64f8](https://github.com/LucasSantana-Dev/Lucky/commit/4be64f863550343ab481ed83cc3d1c79fb607519))

## [2.47.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.47.1...v2.47.2) (2026-09-30)


### Bug Fixes

* **bot:** look up genre tags by primary artist for multi-artist credits ([#2514](https://github.com/LucasSantana-Dev/Lucky/issues/2514)) ([833cbb6](https://github.com/LucasSantana-Dev/Lucky/commit/833cbb67e467ecc7de13b6c95ff906777049143e))
* **deps:** bump brace-expansion override to 5.0.12 ([#2515](https://github.com/LucasSantana-Dev/Lucky/issues/2515)) ([8aede56](https://github.com/LucasSantana-Dev/Lucky/commit/8aede56d66171dba6c54bd1e0d953bfac05fe796))

## [2.47.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.47.0...v2.47.1) (2026-09-29)


### Bug Fixes

* **bot:** apply strict genre guard to last.fm profile seeds ([#2511](https://github.com/LucasSantana-Dev/Lucky/issues/2511)) ([035adc6](https://github.com/LucasSantana-Dev/Lucky/commit/035adc6ee8f158afb9cc97da4f5c20b936bcf060))
* **bot:** move bulk member action helper out of commands directory ([#2504](https://github.com/LucasSantana-Dev/Lucky/issues/2504)) ([9fb8878](https://github.com/LucasSantana-Dev/Lucky/commit/9fb88782c13ac22502a47d5ccae80353d1469a08))
* **bot:** surface skipped youtube tracks on session restore ([#2506](https://github.com/LucasSantana-Dev/Lucky/issues/2506)) ([a756105](https://github.com/LucasSantana-Dev/Lucky/commit/a7561053e68c15511cc74cdb4ae252622700a9c2))
* **dashboard:** stop advertising audio sources in music and docs copy ([#2502](https://github.com/LucasSantana-Dev/Lucky/issues/2502)) ([00c7677](https://github.com/LucasSantana-Dev/Lucky/commit/00c7677b21ea9c9cbdb314de8ef2eb60756edb7f))
* route slash command dispatch through the shared command guard ([#2503](https://github.com/LucasSantana-Dev/Lucky/issues/2503)) ([681c7ba](https://github.com/LucasSantana-Dev/Lucky/commit/681c7ba514dd6625f9b32e6414564edbd7a6fff4))

## [2.47.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.46.0...v2.47.0) (2026-09-29)


### Features

* **bot:** add user feedback pipeline with /feedback and report button ([#2499](https://github.com/LucasSantana-Dev/Lucky/issues/2499)) ([825cff2](https://github.com/LucasSantana-Dev/Lucky/commit/825cff24b22c3739d9204b0e5827f47630a247c9))
* **bot:** add youtube kill switch and music-first help command ([#2481](https://github.com/LucasSantana-Dev/Lucky/issues/2481)) ([80ad63e](https://github.com/LucasSantana-Dev/Lucky/commit/80ad63e95e743d0298f4368e97946d893949e3cd))
* **bot:** one-click music station on join onboarding ([#2487](https://github.com/LucasSantana-Dev/Lucky/issues/2487)) ([f7e0c42](https://github.com/LucasSantana-Dev/Lucky/commit/f7e0c4202e9a126aa45e6c1a0aa3e3bbbe3dc4ff))
* **frontend:** lead overview with music, unify media page headers ([#2496](https://github.com/LucasSantana-Dev/Lucky/issues/2496)) ([84f720b](https://github.com/LucasSantana-Dev/Lucky/commit/84f720bbd6cc3150308fbc0ea0d2c0c5236bb1bb))
* **frontend:** music-first landing copy, drop self-host promotion ([#2479](https://github.com/LucasSantana-Dev/Lucky/issues/2479)) ([7d3f023](https://github.com/LucasSantana-Dev/Lucky/commit/7d3f023f8aa7af6a53b5c3826ebe7c6881517e03))
* **frontend:** repaint dashboard shell and music page ([#2493](https://github.com/LucasSantana-Dev/Lucky/issues/2493)) ([8a367f6](https://github.com/LucasSantana-Dev/Lucky/commit/8a367f6da7c33960ccf4b3550a9f55af7165fe2b))
* **observability:** add activation telemetry for bot and dashboard ([#2482](https://github.com/LucasSantana-Dev/Lucky/issues/2482)) ([03f4ea1](https://github.com/LucasSantana-Dev/Lucky/commit/03f4ea196f0e0d2c71fe00bf4eaa55c037f307c4))


### Bug Fixes

* **deploy:** keep tunnel and webhook on lucky-network ([#2469](https://github.com/LucasSantana-Dev/Lucky/issues/2469)) ([8e500d6](https://github.com/LucasSantana-Dev/Lucky/commit/8e500d6aafbb2798fb7fc1886f12fe61cd890204))

## [2.46.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.45.3...v2.46.0) (2026-09-27)


### Features

* **observability:** prometheus and grafana profile with heartbeat fix ([#2401](https://github.com/LucasSantana-Dev/Lucky/issues/2401)) ([646ec6a](https://github.com/LucasSantana-Dev/Lucky/commit/646ec6ae2e69fb891e0237245f0d8a67f5838ab8))


### Bug Fixes

* **api:** cap role permission edits to what the requesting member holds ([#2463](https://github.com/LucasSantana-Dev/Lucky/issues/2463)) ([55e63ad](https://github.com/LucasSantana-Dev/Lucky/commit/55e63ad94d4f8f8beaaaeaed2e6630cb12adf146))
* **api:** check one module per guild route ([#2449](https://github.com/LucasSantana-Dev/Lucky/issues/2449)) ([6b55514](https://github.com/LucasSantana-Dev/Lucky/commit/6b55514c2c407b959d1bf746ae010048805041dd))
* **api:** spotify oauth callback requires state to match the cookie ([#2460](https://github.com/LucasSantana-Dev/Lucky/issues/2460)) ([2d09103](https://github.com/LucasSantana-Dev/Lucky/commit/2d091032a1ec6dff63a0d2f7b39fe170d54df441))
* **dashboard:** align auto messages with the backend model ([#2443](https://github.com/LucasSantana-Dev/Lucky/issues/2443)) ([4152534](https://github.com/LucasSantana-Dev/Lucky/commit/4152534b2eaa93942e1b9abc48a11779c2e4f54c))
* **dashboard:** block automod save after a failed settings load ([#2457](https://github.com/LucasSantana-Dev/Lucky/issues/2457)) ([5104a97](https://github.com/LucasSantana-Dev/Lucky/commit/5104a9782173762aff51924a1f3dc24b47984759))
* **dashboard:** fix custom commands toggle and add crud ui ([#2446](https://github.com/LucasSantana-Dev/Lucky/issues/2446)) ([8830a93](https://github.com/LucasSantana-Dev/Lucky/commit/8830a93bf7bcd684a62430f2b9609368af9bee32))
* **dashboard:** moderation cases pagination, type filter, search ([#2461](https://github.com/LucasSantana-Dev/Lucky/issues/2461)) ([37cb6e5](https://github.com/LucasSantana-Dev/Lucky/commit/37cb6e58d150b48ca940b52c090bc2e7eea7842c))
* **dashboard:** route recently active server card to an existing route ([#2464](https://github.com/LucasSantana-Dev/Lucky/issues/2464)) ([b5deacd](https://github.com/LucasSantana-Dev/Lucky/commit/b5deacd8df47684fb5986f40437a68e6a27d7d16))
* **dashboard:** save embed templates with thumbnail, image and footer ([#2445](https://github.com/LucasSantana-Dev/Lucky/issues/2445)) ([e964a1f](https://github.com/LucasSantana-Dev/Lucky/commit/e964a1f4c614bb76d7b7b5e737abb0d698136437))
* **dashboard:** server logs search box never reaches the backend ([#2459](https://github.com/LucasSantana-Dev/Lucky/issues/2459)) ([cc319a9](https://github.com/LucasSantana-Dev/Lucky/commit/cc319a99848d17e50b4c54e523debb44991ec49c))
* **dashboard:** twitch notification add and remove report success when they fail ([#2458](https://github.com/LucasSantana-Dev/Lucky/issues/2458)) ([8f87be0](https://github.com/LucasSantana-Dev/Lucky/commit/8f87be068d1b344ed5399dac4e6f11d55ff7ce57))
* **frontend:** hide track history clear for view-only users ([#2442](https://github.com/LucasSantana-Dev/Lucky/issues/2442)) ([7dd6947](https://github.com/LucasSantana-Dev/Lucky/commit/7dd69472138ccb7bb327815436cf01aab8f735b2))
* **frontend:** remove Sentry Session Replay ([#2381](https://github.com/LucasSantana-Dev/Lucky/issues/2381)) ([1d6b1f5](https://github.com/LucasSantana-Dev/Lucky/commit/1d6b1f5cdeae12061e59afebd6f2857ccc2907e7))
* **frontend:** self-host fonts instead of the Google Fonts CDN ([#2382](https://github.com/LucasSantana-Dev/Lucky/issues/2382)) ([af36ea6](https://github.com/LucasSantana-Dev/Lucky/commit/af36ea640da66236d6ed2bf527a3caa45791e9e5))
* **logs:** make SERVER_LOGS a per-guild opt-in, off by default ([#2373](https://github.com/LucasSantana-Dev/Lucky/issues/2373)) ([f0c8fd0](https://github.com/LucasSantana-Dev/Lucky/commit/f0c8fd0a8affcebaa90745a8823ebbd9b72d03d4))
* **monitoring:** default Sentry sampling to 10% ([#2388](https://github.com/LucasSantana-Dev/Lucky/issues/2388)) ([10c6713](https://github.com/LucasSantana-Dev/Lucky/commit/10c67137e476d12ebac2a6b6796f3732a6aa0289))
* **shared:** prune server logs older than 30 days ([#2384](https://github.com/LucasSantana-Dev/Lucky/issues/2384)) ([6dd2b7f](https://github.com/LucasSantana-Dev/Lucky/commit/6dd2b7fe601562aaf48381ddaab1efcb06b844f9))

## [2.45.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.45.2...v2.45.3) (2026-09-10)


### Bug Fixes

* **bot:** abort restoreSnapshot when a stop lands mid-restore ([#2348](https://github.com/LucasSantana-Dev/Lucky/issues/2348)) ([670bd61](https://github.com/LucasSantana-Dev/Lucky/commit/670bd612c3bac8fc8594293228b53fa530c94e23))
* **bot:** prevent track key collision for repeated plays ([#2322](https://github.com/LucasSantana-Dev/Lucky/issues/2322)) ([fa6acd9](https://github.com/LucasSantana-Dev/Lucky/commit/fa6acd94422d53fcf8a48aa769696d32cb825c5a))
* **bot:** top up capped Spotify artist search past limit=10 ([#2343](https://github.com/LucasSantana-Dev/Lucky/issues/2343)) ([7087f8e](https://github.com/LucasSantana-Dev/Lucky/commit/7087f8ea6a6ac2217479bf5d6702bc308ac37084))
* re-check intentional-stop before watchdog recovery actions ([#2323](https://github.com/LucasSantana-Dev/Lucky/issues/2323)) ([ac53571](https://github.com/LucasSantana-Dev/Lucky/commit/ac535719ef4f1420e9b9b7dec4243ad628415d86))
* **shared:** one duration parser, so giveaways accept seconds ([#2338](https://github.com/LucasSantana-Dev/Lucky/issues/2338)) ([9b720b8](https://github.com/LucasSantana-Dev/Lucky/commit/9b720b8226db66956f9cdffd70eb54272c10d169))

## [2.45.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.45.1...v2.45.2) (2026-09-10)


### Bug Fixes

* **bot:** last.fm timing race when track changes mid-request ([#2321](https://github.com/LucasSantana-Dev/Lucky/issues/2321)) ([870d458](https://github.com/LucasSantana-Dev/Lucky/commit/870d45836f8c2fe91488282447c35758df0577ca))

## [2.45.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.45.0...v2.45.1) (2026-09-09)


### Bug Fixes

* **bot:** move artist discography helper out of commands scan path ([#2319](https://github.com/LucasSantana-Dev/Lucky/issues/2319)) ([39226be](https://github.com/LucasSantana-Dev/Lucky/commit/39226becb1446af54785cbfba47044f48b700b24))

## [2.45.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.44.0...v2.45.0) (2026-09-09)


### Features

* **bot:** add /bulk-remove-role command ([#2278](https://github.com/LucasSantana-Dev/Lucky/issues/2278)) ([41d379b](https://github.com/LucasSantana-Dev/Lucky/commit/41d379b3c151a29c0b2517f3f76b8c30abb8c037))

## [2.44.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.43.6...v2.44.0) (2026-09-09)


### Features

* **bot:** add discography mode to /artist command ([#2305](https://github.com/LucasSantana-Dev/Lucky/issues/2305)) ([6f96c83](https://github.com/LucasSantana-Dev/Lucky/commit/6f96c83e7126ab2c746018d08b53c1114d7bd33a))

## [2.43.6](https://github.com/LucasSantana-Dev/Lucky/compare/v2.43.5...v2.43.6) (2026-09-09)


### Bug Fixes

* **bot:** demote unrequested remix/edit candidates in track resolution ([#2265](https://github.com/LucasSantana-Dev/Lucky/issues/2265)) ([77f4eb0](https://github.com/LucasSantana-Dev/Lucky/commit/77f4eb03c05a88438e913e3649cdf4e045fc97a6))

## [2.43.5](https://github.com/LucasSantana-Dev/Lucky/compare/v2.43.4...v2.43.5) (2026-09-08)


### Bug Fixes

* **bot:** delete session snapshot on voice-kick disconnect ([#2310](https://github.com/LucasSantana-Dev/Lucky/issues/2310)) ([2d2b65e](https://github.com/LucasSantana-Dev/Lucky/commit/2d2b65ef5b2918749477cdd2cb83a8fe6c0d6879))

## [2.43.4](https://github.com/LucasSantana-Dev/Lucky/compare/v2.43.3...v2.43.4) (2026-09-08)


### Bug Fixes

* **bot:** repair 5 silently-broken teardown blocks in tests/setup.ts ([#2251](https://github.com/LucasSantana-Dev/Lucky/issues/2251)) ([98619a6](https://github.com/LucasSantana-Dev/Lucky/commit/98619a6a71d359c65b9c6835840f928fdd424a72))

## [2.43.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.43.2...v2.43.3) (2026-09-08)


### Bug Fixes

* **bot:** log missing-permissions failures on automod message delete ([#2248](https://github.com/LucasSantana-Dev/Lucky/issues/2248)) ([7a6690b](https://github.com/LucasSantana-Dev/Lucky/commit/7a6690b68c5b7d7c124bfc673ad5ba0e1677186b))

## [2.43.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.43.1...v2.43.2) (2026-09-08)


### Bug Fixes

* **bot:** wire startup session restore into the ready handler ([#2261](https://github.com/LucasSantana-Dev/Lucky/issues/2261)) ([ec5db14](https://github.com/LucasSantana-Dev/Lucky/commit/ec5db1400a883d6765c5320e61999bf73da02023))

## [2.43.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.43.0...v2.43.1) (2026-09-07)


### Bug Fixes

* **bot:** auto-disable channel purge configs after repeated failures ([#2275](https://github.com/LucasSantana-Dev/Lucky/issues/2275)) ([c469fc6](https://github.com/LucasSantana-Dev/Lucky/commit/c469fc6f9509d8bf94e4ed5aab92f1d493e0f77b))

## [2.43.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.42.1...v2.43.0) (2026-09-07)


### Features

* **bot:** add server-log ignore-list for channels/roles/users ([#2281](https://github.com/LucasSantana-Dev/Lucky/issues/2281)) ([ea1a596](https://github.com/LucasSantana-Dev/Lucky/commit/ea1a5966dfb978f108d964bb4b0c7b64dfb9bca7))


### Bug Fixes

* **bot:** add 429 retry resilience to twitch user lookups ([#2272](https://github.com/LucasSantana-Dev/Lucky/issues/2272)) ([9d3a90a](https://github.com/LucasSantana-Dev/Lucky/commit/9d3a90a33fa3dce656913bc39dfb65abdab18757))
* **bot:** clear stale intentional-stop flag on new session ([#2284](https://github.com/LucasSantana-Dev/Lucky/issues/2284)) ([7b7245a](https://github.com/LucasSantana-Dev/Lucky/commit/7b7245a1fdcfb13c46c3393f0a7397d5aa2718db))
* **frontend:** remove raw axios escape hatch from the api service ([#2266](https://github.com/LucasSantana-Dev/Lucky/issues/2266)) ([4571a0a](https://github.com/LucasSantana-Dev/Lucky/commit/4571a0ad87cb14bb73b7f527653a432350b28d49))

## [2.42.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.42.0...v2.42.1) (2026-09-07)


### Bug Fixes

* **backend:** force jest to run in-band to kill the socket-hang-up flake ([#2274](https://github.com/LucasSantana-Dev/Lucky/issues/2274)) ([85c2e7d](https://github.com/LucasSantana-Dev/Lucky/commit/85c2e7d7eb5cdf4776da97fb896c68ee59e1cb9e))
* **bot:** route criativaria live notifications through the twitch barrel ([#2271](https://github.com/LucasSantana-Dev/Lucky/issues/2271)) ([36ca173](https://github.com/LucasSantana-Dev/Lucky/commit/36ca17370c3ecf955f5cfc966486d7ae8f56a042))
* **frontend:** raise Changelog test timeout to fix CI flake ([#2280](https://github.com/LucasSantana-Dev/Lucky/issues/2280)) ([07608ca](https://github.com/LucasSantana-Dev/Lucky/commit/07608ca619789be21a7e9f1f14ee1ec30a9c9b58))

## [2.42.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.41.1...v2.42.0) (2026-09-06)


### Features

* add forum discussion cta and autoplay telemetry panel ([#2232](https://github.com/LucasSantana-Dev/Lucky/issues/2232)) ([498e5cf](https://github.com/LucasSantana-Dev/Lucky/commit/498e5cfc96f8d4b66a49056a18d5ddc1abacef62))


### Bug Fixes

* **backend:** close guild settings/autoplay access-control gap ([#2244](https://github.com/LucasSantana-Dev/Lucky/issues/2244)) ([befb8e6](https://github.com/LucasSantana-Dev/Lucky/commit/befb8e63857314720484ee5483315f9287d57a0c))
* **backend:** close music playback/queue/state access-control gap ([#2245](https://github.com/LucasSantana-Dev/Lucky/issues/2245)) ([f466216](https://github.com/LucasSantana-Dev/Lucky/commit/f4662162cad8e119ea82383b4c98db590bf1a830))
* **backend:** prioritize session state, rate limit oauth connect routes ([#2229](https://github.com/LucasSantana-Dev/Lucky/issues/2229)) ([377b4eb](https://github.com/LucasSantana-Dev/Lucky/commit/377b4eb9d77d4f15c73c8f1c372fdae0c7016451))
* **bot:** accept uppercase schemes in the url guard ([#2200](https://github.com/LucasSantana-Dev/Lucky/issues/2200)) ([09dd5fd](https://github.com/LucasSantana-Dev/Lucky/commit/09dd5fd575688d250a20e40a3adcac46714802e5))
* **bot:** promote hidden failure logs to warn level ([#2176](https://github.com/LucasSantana-Dev/Lucky/issues/2176)) ([1947f77](https://github.com/LucasSantana-Dev/Lucky/commit/1947f7711c8fd572f957f2b5d273c7a31c35962b))
* **bot:** raise yt-dlp start timeout, run core stage, report final pool size ([#2171](https://github.com/LucasSantana-Dev/Lucky/issues/2171)) ([d2eacef](https://github.com/LucasSantana-Dev/Lucky/commit/d2eacefaef478b392b89ff7523372dc271d15942))
* **bot:** resolve plain-text spotify searches instead of noresulterror ([#2179](https://github.com/LucasSantana-Dev/Lucky/issues/2179)) ([3e504e3](https://github.com/LucasSantana-Dev/Lucky/commit/3e504e3dca0eface9ab32ce695374a9b74a85708))
* **bot:** stop autoplay snapshot resurrection after /stop ([#2242](https://github.com/LucasSantana-Dev/Lucky/issues/2242)) ([85bb951](https://github.com/LucasSantana-Dev/Lucky/commit/85bb951c6523143b9fc3970c82e6f060ae781604))
* **bot:** stop hiding player, alert, idle-disconnect and xp failures ([#2175](https://github.com/LucasSantana-Dev/Lucky/issues/2175)) ([4b9b152](https://github.com/LucasSantana-Dev/Lucky/commit/4b9b152eef79311532634a2ff0795508e4427551)), closes [#2153](https://github.com/LucasSantana-Dev/Lucky/issues/2153) [#2155](https://github.com/LucasSantana-Dev/Lucky/issues/2155) [#2156](https://github.com/LucasSantana-Dev/Lucky/issues/2156) [#2157](https://github.com/LucasSantana-Dev/Lucky/issues/2157)
* **bot:** stop warning on url normalization for plain-text queries ([#2198](https://github.com/LucasSantana-Dev/Lucky/issues/2198)) ([4ba6841](https://github.com/LucasSantana-Dev/Lucky/commit/4ba684136776c8a5c9a641894446e1a78d508c8f))
* **bot:** validate url hosts and warn on spotify search outages ([#2235](https://github.com/LucasSantana-Dev/Lucky/issues/2235)) ([37e8177](https://github.com/LucasSantana-Dev/Lucky/commit/37e8177998854044797ecff570d5fef442347644))
* **bot:** wire real recent history into duplicate detection ([#2197](https://github.com/LucasSantana-Dev/Lucky/issues/2197)) ([2c5aa76](https://github.com/LucasSantana-Dev/Lucky/commit/2c5aa762700bfa0cacccc314ea6a61f62497e60d))
* bump node base digest and pin safe mysql2/qs versions ([#2230](https://github.com/LucasSantana-Dev/Lucky/issues/2230)) ([83d0a80](https://github.com/LucasSantana-Dev/Lucky/commit/83d0a80d860f4f4e16d66b8ebc08ad7075de418c))
* **dashboard:** persist server settings to real guildsettings columns ([#2236](https://github.com/LucasSantana-Dev/Lucky/issues/2236)) ([6595fbc](https://github.com/LucasSantana-Dev/Lucky/commit/6595fbc7ff58a5b567818d3723bdb652e9ae636f))
* **deps:** pin override ranges to exact versions ([#2196](https://github.com/LucasSantana-Dev/Lucky/issues/2196)) ([c59a023](https://github.com/LucasSantana-Dev/Lucky/commit/c59a023d8cf149200aeb3a9b2b9384365c628301))
* **deps:** sync lockfile with undici 7.29.1 so npm ci passes again ([#2186](https://github.com/LucasSantana-Dev/Lucky/issues/2186)) ([2fcef3c](https://github.com/LucasSantana-Dev/Lucky/commit/2fcef3cbec9b334e144ab3ebf3b9b97280471e93))
* **docker:** bump bot image base to clear two high cves ([#2183](https://github.com/LucasSantana-Dev/Lucky/issues/2183)) ([6d557ec](https://github.com/LucasSantana-Dev/Lucky/commit/6d557ecae56ff4d282bf22f2ce8aec59f3a7a6ab))
* **docker:** scope the apk upgrade to libexpat ([#2191](https://github.com/LucasSantana-Dev/Lucky/issues/2191)) ([5e8378b](https://github.com/LucasSantana-Dev/Lucky/commit/5e8378b8e48771272812f659775ebdff241a6dac))
* **frontend:** stop the login auth-check loop, refresh stale e2e specs ([#2205](https://github.com/LucasSantana-Dev/Lucky/issues/2205)) ([19cb594](https://github.com/LucasSantana-Dev/Lucky/commit/19cb594d2a4ce8476de0147d6e4a5140af955e00))
* **observability:** distinguish autoplay collector skip vs dry vs vetoed ([#2199](https://github.com/LucasSantana-Dev/Lucky/issues/2199)) ([c078aca](https://github.com/LucasSantana-Dev/Lucky/commit/c078aca9d93d10a0dba936e27c398ee14bd23c9d))
* validate guild ids and twitch reconnect url before outbound requests ([#2173](https://github.com/LucasSantana-Dev/Lucky/issues/2173)) ([fb8a762](https://github.com/LucasSantana-Dev/Lucky/commit/fb8a762871295300fbfc182c4feb86e19a92cab3))
* warn on swallowed session, ticket, track errors; fix idle race ([#2231](https://github.com/LucasSantana-Dev/Lucky/issues/2231)) ([3e45a84](https://github.com/LucasSantana-Dev/Lucky/commit/3e45a84f8ecf350ff332efaaf93fd961646a7dda))

## [2.41.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.41.0...v2.41.1) (2026-09-04)


### Bug Fixes

* **bot:** log the autoplay source breakdown on an empty pool ([#2149](https://github.com/LucasSantana-Dev/Lucky/issues/2149)) ([10f12cf](https://github.com/LucasSantana-Dev/Lucky/commit/10f12cf21c862efed7434fcb507b801921783311))
* **bot:** refresh the soundcloud client id instead of trusting boot ([#2144](https://github.com/LucasSantana-Dev/Lucky/issues/2144)) ([3274aa9](https://github.com/LucasSantana-Dev/Lucky/commit/3274aa97f0965b9a4ddb447dcaaf4292092f1609))
* **deps:** bump fast-uri past the ssrf advisories, refresh audit gate ([#2148](https://github.com/LucasSantana-Dev/Lucky/issues/2148)) ([d67daa7](https://github.com/LucasSantana-Dev/Lucky/commit/d67daa7c7933774ad008e9b928706e7ec9b4bf77))

## [2.41.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.40.3...v2.41.0) (2026-09-02)


### Features

* **observability:** log requested query, fix silent catches ([#2135](https://github.com/LucasSantana-Dev/Lucky/issues/2135)) ([ea17ab5](https://github.com/LucasSantana-Dev/Lucky/commit/ea17ab506151dea9cd3a5ab049894d895b883682))

## [2.40.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.40.2...v2.40.3) (2026-08-27)


### Bug Fixes

* **ci:** run the scripts/ tests, and fix the one that was red ([#2122](https://github.com/LucasSantana-Dev/Lucky/issues/2122)) ([37d516c](https://github.com/LucasSantana-Dev/Lucky/commit/37d516c228afcf73206adc7561ce004f6208d100))

## [2.40.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.40.1...v2.40.2) (2026-08-27)


### Bug Fixes

* **webhooks:** read the v1 payload shape, not just the v1 signature ([#2119](https://github.com/LucasSantana-Dev/Lucky/issues/2119)) ([9f9fbc6](https://github.com/LucasSantana-Dev/Lucky/commit/9f9fbc64a7bc75c425b6fc5c2a9549349016dfd9))

## [2.40.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.40.0...v2.40.1) (2026-08-27)


### Bug Fixes

* **i18n:** add the json import attribute that crash-looped the bot ([#2117](https://github.com/LucasSantana-Dev/Lucky/issues/2117)) ([69aa096](https://github.com/LucasSantana-Dev/Lucky/commit/69aa0961d1e74c396c1f06084ccc496c878d3fbc))

## [2.40.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.39.8...v2.40.0) (2026-08-26)


### Features

* **i18n:** bot language primitives and the first translated surface ([#2102](https://github.com/LucasSantana-Dev/Lucky/issues/2102)) ([68346bd](https://github.com/LucasSantana-Dev/Lucky/commit/68346bdc74d370143f1085caec513437ed19f0d9))
* **music:** speak on stage channels instead of failing silently ([#2107](https://github.com/LucasSantana-Dev/Lucky/issues/2107)) ([4d57262](https://github.com/LucasSantana-Dev/Lucky/commit/4d57262a76f32e609ba2b92a21da6f970ef56e51))
* **scripts:** one-off broadcast for top.gg listing and support server ([#2100](https://github.com/LucasSantana-Dev/Lucky/issues/2100)) ([6398a07](https://github.com/LucasSantana-Dev/Lucky/commit/6398a071c5060ee668c67dd0ee07870ef79efe60))
* **webhooks:** verify top.gg v1 hmac signatures ([#2103](https://github.com/LucasSantana-Dev/Lucky/issues/2103)) ([4166574](https://github.com/LucasSantana-Dev/Lucky/commit/416657467ab4cbaa20d58fdd4cff3702075c8547))


### Bug Fixes

* **music:** strip youtube mix context so /play resolves the video ([#2104](https://github.com/LucasSantana-Dev/Lucky/issues/2104)) ([bf027b7](https://github.com/LucasSantana-Dev/Lucky/commit/bf027b7b865965fc10e516f50e015d5d8701af9c))


### Performance Improvements

* **ci:** cancel superseded runs and give docker one cache writer ([#2112](https://github.com/LucasSantana-Dev/Lucky/issues/2112)) ([505bd92](https://github.com/LucasSantana-Dev/Lucky/commit/505bd9252a555bc43351d9e14727301695c1b853))

## [2.39.8](https://github.com/LucasSantana-Dev/Lucky/compare/v2.39.7...v2.39.8) (2026-08-24)


### Bug Fixes

* **frontend:** point support link at our own support server ([#2092](https://github.com/LucasSantana-Dev/Lucky/issues/2092)) ([0e39fb0](https://github.com/LucasSantana-Dev/Lucky/commit/0e39fb048e3f205616e425f032a66342e92925d2))
* **nginx:** route /webhooks/ to backend so top.gg vote calls land ([#2089](https://github.com/LucasSantana-Dev/Lucky/issues/2089)) ([5b084b2](https://github.com/LucasSantana-Dev/Lucky/commit/5b084b2e51c8abf8e31b6e17b76177a6f5dc8fa4))

## [2.39.7](https://github.com/LucasSantana-Dev/Lucky/compare/v2.39.6...v2.39.7) (2026-08-23)


### Bug Fixes

* **shared:** write the log level as a parseable token ([#2081](https://github.com/LucasSantana-Dev/Lucky/issues/2081)) ([c66edc3](https://github.com/LucasSantana-Dev/Lucky/commit/c66edc31af08b05e3956ffbde4393ddf1349c796))

## [2.39.6](https://github.com/LucasSantana-Dev/Lucky/compare/v2.39.5...v2.39.6) (2026-08-22)


### Bug Fixes

* **bot:** drop the audio-features scoring path, spotify returns 403 ([#2074](https://github.com/LucasSantana-Dev/Lucky/issues/2074)) ([11891bf](https://github.com/LucasSantana-Dev/Lucky/commit/11891bf10c519b31c81485a24973b7ebda14022e))
* **bot:** drop the autoplay arm that calls a removed spotify endpoint ([#2071](https://github.com/LucasSantana-Dev/Lucky/issues/2071)) ([682a795](https://github.com/LucasSantana-Dev/Lucky/commit/682a7959f8fcff1933aeb7d16b90b6b96df00cbd))
* **bot:** fall back past a dead spotify arm in /artist ([#2052](https://github.com/LucasSantana-Dev/Lucky/issues/2052)) ([45dc998](https://github.com/LucasSantana-Dev/Lucky/commit/45dc998c9477eb406b5479a883f04a1b12674e0d))
* **bot:** make three silent /play failures observable ([#2062](https://github.com/LucasSantana-Dev/Lucky/issues/2062)) ([e6b2810](https://github.com/LucasSantana-Dev/Lucky/commit/e6b28100185860e0b17052dd3148087a23d7967f))
* **bot:** pick closest-duration soundcloud fallback match ([#2049](https://github.com/LucasSantana-Dev/Lucky/issues/2049)) ([738efb8](https://github.com/LucasSantana-Dev/Lucky/commit/738efb8a7f39f1f17584310c9d6508c28216d6e5))
* **bot:** report a dead autoplay replenish at error level ([#2063](https://github.com/LucasSantana-Dev/Lucky/issues/2063)) ([2c5962e](https://github.com/LucasSantana-Dev/Lucky/commit/2c5962e649c198d3d6b0d09505a457b600a42c66))
* **bot:** report spotify extractor health instead of failing silently ([#2060](https://github.com/LucasSantana-Dev/Lucky/issues/2060)) ([ddaa287](https://github.com/LucasSantana-Dev/Lucky/commit/ddaa287185764c0d046ef686819558c00d4df137))
* **bot:** rerank search results toward exact artist/title match ([#2045](https://github.com/LucasSantana-Dev/Lucky/issues/2045)) ([0c719d5](https://github.com/LucasSantana-Dev/Lucky/commit/0c719d59ccf66048fa9ab84eace718ec1b811bf6))
* **bot:** resolve /album text queries to an album url ([#2053](https://github.com/LucasSantana-Dev/Lucky/issues/2053)) ([4498299](https://github.com/LucasSantana-Dev/Lucky/commit/44982991cfab7adfe4b6bd68c46d9e9cce557268))
* **bot:** restore youtube-dl-exec, discord-player-youtubei needs it undeclared ([#2040](https://github.com/LucasSantana-Dev/Lucky/issues/2040)) ([c75475b](https://github.com/LucasSantana-Dev/Lucky/commit/c75475b5a262d10bb71f14705787cf73bbe8fe4a))
* **bot:** stop reporting an outage when the fallbacks found nothing ([#2069](https://github.com/LucasSantana-Dev/Lucky/issues/2069)) ([37412e2](https://github.com/LucasSantana-Dev/Lucky/commit/37412e27e5d354303b0fe62d558290375989d74f))
* **bot:** surface dead last.fm env session key to sentry ([#2047](https://github.com/LucasSantana-Dev/Lucky/issues/2047)) ([3c97291](https://github.com/LucasSantana-Dev/Lucky/commit/3c9729156983b055068a31b83d097e675f83be87))
* **bot:** update a case reason through the service layer ([#2066](https://github.com/LucasSantana-Dev/Lucky/issues/2066)) ([187d783](https://github.com/LucasSantana-Dev/Lucky/commit/187d783fac2e2d591d12037a41983bcc1e2ff59a))
* **bot:** use metadata setter instead of direct property assignment ([#2042](https://github.com/LucasSantana-Dev/Lucky/issues/2042)) ([740d53e](https://github.com/LucasSantana-Dev/Lucky/commit/740d53e7aacf86de9b9e51440fced4ed602f04f2))


### Performance Improvements

* **bot:** cut yt-dlp timeout from 15s to 6s ([#2044](https://github.com/LucasSantana-Dev/Lucky/issues/2044)) ([39e9e3c](https://github.com/LucasSantana-Dev/Lucky/commit/39e9e3cd9705199f3836658a031e8c083f3d71e5))

## [2.39.5](https://github.com/LucasSantana-Dev/Lucky/compare/v2.39.4...v2.39.5) (2026-08-19)


### Bug Fixes

* **bot:** support yt-dlp cookies file to dodge YouTube 403 ([#2036](https://github.com/LucasSantana-Dev/Lucky/issues/2036)) ([2ec1868](https://github.com/LucasSantana-Dev/Lucky/commit/2ec18682ecf3fd3dafa7f1db5540c6c415d4274b))
* **deps:** override deepmerge-ts to 8.0.1 to close security gate ([#2038](https://github.com/LucasSantana-Dev/Lucky/issues/2038)) ([04a7f85](https://github.com/LucasSantana-Dev/Lucky/commit/04a7f850afcda268d2ee6a592ea459de421e2c5a))
* drop dead guild-guard entry for nonexistent features route ([#2030](https://github.com/LucasSantana-Dev/Lucky/issues/2030)) ([522139c](https://github.com/LucasSantana-Dev/Lucky/commit/522139c6297eacfed685fba63faa3bc6c80fea74))
* unblock ioredis/bullmq bumps by deduping stale lockfile ([#2033](https://github.com/LucasSantana-Dev/Lucky/issues/2033)) ([0c6cb0d](https://github.com/LucasSantana-Dev/Lucky/commit/0c6cb0dab98385c589fa644ca6f894e566bf492f))

## [2.39.4](https://github.com/LucasSantana-Dev/Lucky/compare/v2.39.3...v2.39.4) (2026-08-14)


### Bug Fixes

* **ci:** bump docker-build retries from 2 to 4 (5 attempts total) ([#2016](https://github.com/LucasSantana-Dev/Lucky/issues/2016)) ([25af082](https://github.com/LucasSantana-Dev/Lucky/commit/25af0824ff20b6b0a0653d04a4ea5d48b54d9031))
* **ci:** disable cache-to (not just cache-from) on docker-build retries ([#2013](https://github.com/LucasSantana-Dev/Lucky/issues/2013)) ([608f1d5](https://github.com/LucasSantana-Dev/Lucky/commit/608f1d57216bfe95bae11ddc1ef4af114b04f166))
* **ci:** serialize buildkit stage execution to kill the checksum race ([#2018](https://github.com/LucasSantana-Dev/Lucky/issues/2018)) ([ec4b5fd](https://github.com/LucasSantana-Dev/Lucky/commit/ec4b5fd65bdefcb8404030aef535fef66e47fe5f))
* **docker:** decouple deps-production-base from installed-deps ([#2017](https://github.com/LucasSantana-Dev/Lucky/issues/2017)) ([cfd3a5e](https://github.com/LucasSantana-Dev/Lucky/commit/cfd3a5ec9e0ff0c2b139ff7e7bb7ad0bad8c5ccf))

## [2.39.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.39.2...v2.39.3) (2026-08-12)


### Bug Fixes

* **bot:** expose degraded-extractor signal and honest play error ([#1999](https://github.com/LucasSantana-Dev/Lucky/issues/1999)) ([8348bd6](https://github.com/LucasSantana-Dev/Lucky/commit/8348bd6bef6895eadb0654ccbdd7e7e1fd7d2de6))
* **bot:** unlink dead Last.fm sessions on error 9 and notify once ([#1946](https://github.com/LucasSantana-Dev/Lucky/issues/1946)) ([d22b8bd](https://github.com/LucasSantana-Dev/Lucky/commit/d22b8bd6998bc87394d23ff883ecb17a2afdbf42))
* **ci:** add a second retry for docker-build ([#2007](https://github.com/LucasSantana-Dev/Lucky/issues/2007)) ([9347c55](https://github.com/LucasSantana-Dev/Lucky/commit/9347c556b04eebb17c676f85a34c64f302466606))
* **ci:** extract node_modules before per-workspace build steps run ([#2006](https://github.com/LucasSantana-Dev/Lucky/issues/2006)) ([ae577d1](https://github.com/LucasSantana-Dev/Lucky/commit/ae577d13cde5c2aee8f5248ec66b5460e5fc5569))
* **ci:** free disk space before Docker builds to prevent BuildKit GC race ([#2003](https://github.com/LucasSantana-Dev/Lucky/issues/2003)) ([5bcd388](https://github.com/LucasSantana-Dev/Lucky/commit/5bcd388adc94165593733874e6b42d02bbb5c2c2))
* **ci:** isolate docker cache scope by branch ([#2012](https://github.com/LucasSantana-Dev/Lucky/issues/2012)) ([5d25ec8](https://github.com/LucasSantana-Dev/Lucky/commit/5d25ec88086a00671bee5fca0348040d09983026))
* **ci:** pin node:24-alpine base image by digest ([#2004](https://github.com/LucasSantana-Dev/Lucky/issues/2004)) ([f154bfe](https://github.com/LucasSantana-Dev/Lucky/commit/f154bfeb46e50b5069848e9d6f6f460d5f24b147))
* **ci:** skip gha cache-from on docker-build retries ([#2008](https://github.com/LucasSantana-Dev/Lucky/issues/2008)) ([89dbb90](https://github.com/LucasSantana-Dev/Lucky/commit/89dbb9037feec4905fdacd63865b900b076abdd0))
* **ci:** split deps-production per production target ([#2005](https://github.com/LucasSantana-Dev/Lucky/issues/2005)) ([43aacce](https://github.com/LucasSantana-Dev/Lucky/commit/43aacce255be754e842fafcfbdfa7f078d0397fd))

## [2.39.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.39.1...v2.39.2) (2026-08-10)


### Bug Fixes

* **bot:** guard voice/session mutations with stop/suppress flags ([#1998](https://github.com/LucasSantana-Dev/Lucky/issues/1998)) ([23eaba2](https://github.com/LucasSantana-Dev/Lucky/commit/23eaba2e3d5e8d5a435d635fd15fbb9e6d3be003))
* **ci:** clear stale audit-gate entries and bump fixed advisories ([#1942](https://github.com/LucasSantana-Dev/Lucky/issues/1942)) ([adf710b](https://github.com/LucasSantana-Dev/Lucky/commit/adf710bc5bece62d815912f3929ee55bcc9b872e))
* **ci:** clear stale audit-gate entries and bump fixed advisories ([#1960](https://github.com/LucasSantana-Dev/Lucky/issues/1960)) ([2c17c99](https://github.com/LucasSantana-Dev/Lucky/commit/2c17c995be9fb248594dcd0b8a3cf9cb9fb07101))

## [2.39.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.39.0...v2.39.1) (2026-07-30)


### Bug Fixes

* **music:** stop the attachment extractor swallowing text searches ([#1930](https://github.com/LucasSantana-Dev/Lucky/issues/1930)) ([879c69f](https://github.com/LucasSantana-Dev/Lucky/commit/879c69fc99b4c644f36fe9eb04a04a501a8b63cf))

## [2.39.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.38.1...v2.39.0) (2026-07-30)


### Features

* **bot:** surface stream bridge fallback stage in now playing footer ([#1920](https://github.com/LucasSantana-Dev/Lucky/issues/1920)) ([0934413](https://github.com/LucasSantana-Dev/Lucky/commit/093441360e1c097e18c9c1090a86395b7f2d1718))


### Bug Fixes

* **deploy:** make rolled-back deploys visible in failure output ([#1922](https://github.com/LucasSantana-Dev/Lucky/issues/1922)) ([e0d7f2f](https://github.com/LucasSantana-Dev/Lucky/commit/e0d7f2fa13d60c1dfe70feb25d5ae53c3768e4d2))
* **invite:** adopt the adr curated permission set ([#1927](https://github.com/LucasSantana-Dev/Lucky/issues/1927)) ([d5d0c53](https://github.com/LucasSantana-Dev/Lucky/commit/d5d0c538a3345420c1117e6ae61d0cec9f03225d))
* **monitoring:** repair broken-by-design memory alerts and cut alert noise ([#1917](https://github.com/LucasSantana-Dev/Lucky/issues/1917)) ([6c26ce1](https://github.com/LucasSantana-Dev/Lucky/commit/6c26ce1a4a2d878e2f05e198596b047766dc8202))

## [2.38.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.38.0...v2.38.1) (2026-07-28)


### Bug Fixes

* **docker:** move upstream-active.conf out of conf.d glob ([#1910](https://github.com/LucasSantana-Dev/Lucky/issues/1910)) ([d556c91](https://github.com/LucasSantana-Dev/Lucky/commit/d556c9168979fd339b20a3a1295743fa56596e63))
* **docker:** ship upstream-active.conf in nginx image ([#1908](https://github.com/LucasSantana-Dev/Lucky/issues/1908)) ([e10f025](https://github.com/LucasSantana-Dev/Lucky/commit/e10f0258dabca9a4a57a734e9ada5825a6b5668f))

## [2.38.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.37.3...v2.38.0) (2026-07-27)


### Features

* **bot:** add /ticket-setup for support category and agent role ([#1863](https://github.com/LucasSantana-Dev/Lucky/issues/1863)) ([3f4af39](https://github.com/LucasSantana-Dev/Lucky/commit/3f4af39f6d4a94f03773d07a753a253a233159e1))
* **frontend:** per-action loading and connection gating on music controls ([#1866](https://github.com/LucasSantana-Dev/Lucky/issues/1866)) ([2dda60f](https://github.com/LucasSantana-Dev/Lucky/commit/2dda60f25cc029632049af592f0626d6f8192cfc))
* **frontend:** show stale progress when music SSE lags ([#1867](https://github.com/LucasSantana-Dev/Lucky/issues/1867)) ([4952e73](https://github.com/LucasSantana-Dev/Lucky/commit/4952e73da2800d061950ec81e80e12eeba36679f))
* **music:** surface recommendationReason in nowplaying and queue ([#1864](https://github.com/LucasSantana-Dev/Lucky/issues/1864)) ([960fd62](https://github.com/LucasSantana-Dev/Lucky/commit/960fd62deba4aef7c83d1a2a43c3c56efb3b0283))
* **ops:** blue/green zero-downtime deploys — Phase 1 web tier ([#1786](https://github.com/LucasSantana-Dev/Lucky/issues/1786)) ([f5f7597](https://github.com/LucasSantana-Dev/Lucky/commit/f5f7597f827ea68e30501db64bf7b1110fdbc552))


### Bug Fixes

* **docker:** make compose stack boot from a fresh .env ([#1674](https://github.com/LucasSantana-Dev/Lucky/issues/1674)) ([babe0ef](https://github.com/LucasSantana-Dev/Lucky/commit/babe0efabc7f8bd2a71620a17c62910f8665f6b0))
* **docker:** treat an empty db password as missing in compose guards ([#1881](https://github.com/LucasSantana-Dev/Lucky/issues/1881)) ([718c0ad](https://github.com/LucasSantana-Dev/Lucky/commit/718c0ad311bd2ea46e9f1d7e7a55530a57b96a64))
* **frontend:** make landing page usable at mobile widths ([#1865](https://github.com/LucasSantana-Dev/Lucky/issues/1865)) ([6190350](https://github.com/LucasSantana-Dev/Lucky/commit/6190350e5ba866126e7464bc4cd7cba312e779b1))
* **frontend:** stop hero grid columns overflowing on narrow viewports ([#1874](https://github.com/LucasSantana-Dev/Lucky/issues/1874)) ([ce5cea0](https://github.com/LucasSantana-Dev/Lucky/commit/ce5cea09e1051142f3871921d3fdfc5b39cb4eab))
* **invite:** add /invite where cloudflare pages reads it ([#1895](https://github.com/LucasSantana-Dev/Lucky/issues/1895)) ([0528f66](https://github.com/LucasSantana-Dev/Lucky/commit/0528f66b5a9422c81f2a72bbce700d8da197bba3))

## [2.37.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.37.2...v2.37.3) (2026-07-27)


### Bug Fixes

* **invite:** route /invite through the backend and unify the permissions ([#1893](https://github.com/LucasSantana-Dev/Lucky/issues/1893)) ([9372961](https://github.com/LucasSantana-Dev/Lucky/commit/93729617812dbde06ee12e8e0d3dfb1c424a22d3))

## [2.37.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.37.1...v2.37.2) (2026-07-26)


### Bug Fixes

* **docker:** ship packages/shared's nested node_modules to runtime ([#1875](https://github.com/LucasSantana-Dev/Lucky/issues/1875)) ([6516ad2](https://github.com/LucasSantana-Dev/Lucky/commit/6516ad2e3fd8459e3910cf89de690eaf7042fe85))

## [2.37.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.37.0...v2.37.1) (2026-07-26)


### Bug Fixes

* **bot:** register slash commands globally, not per cached guild ([#1887](https://github.com/LucasSantana-Dev/Lucky/issues/1887)) ([f7d38d5](https://github.com/LucasSantana-Dev/Lucky/commit/f7d38d535f5a4fe2f4488c888f3bb81de7680eed))
* **ci:** make the security gate passable and clear production advisories ([#1876](https://github.com/LucasSantana-Dev/Lucky/issues/1876)) ([ca410d2](https://github.com/LucasSantana-Dev/Lucky/commit/ca410d2cb0f303c941e185548ccfe083a33d127c))
* **frontend:** make /invite reach discord and stop asking for admin ([#1889](https://github.com/LucasSantana-Dev/Lucky/issues/1889)) ([c322834](https://github.com/LucasSantana-Dev/Lucky/commit/c3228345c8f5d7b12aa6fe306a5c86e6d755a47c))

## [2.37.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.36.1...v2.37.0) (2026-07-22)


### Features

* **bot:** channel cleanup with interval purge and ttl delete ([#1687](https://github.com/LucasSantana-Dev/Lucky/issues/1687)) ([11285da](https://github.com/LucasSantana-Dev/Lucky/commit/11285da1655a0d677f10c0d19af545eb55b0e024))
* **security:** add hsts and permissions-policy to vercel.json headers ([#1868](https://github.com/LucasSantana-Dev/Lucky/issues/1868)) ([b6e88e3](https://github.com/LucasSantana-Dev/Lucky/commit/b6e88e37930c2c852a321cfd2c541dfda2d230fd))


### Bug Fixes

* **ci:** bump org workflow SHA to fix claude-review failures ([#1836](https://github.com/LucasSantana-Dev/Lucky/issues/1836)) ([8a05edd](https://github.com/LucasSantana-Dev/Lucky/commit/8a05edd0160c6b8078b282a9c880a394ce0bd4fd))
* **ci:** make claude-review non-blocking — upstream action crash ([#1836](https://github.com/LucasSantana-Dev/Lucky/issues/1836)) ([#1862](https://github.com/LucasSantana-Dev/Lucky/issues/1862)) ([1e6357a](https://github.com/LucasSantana-Dev/Lucky/commit/1e6357a970717dd8ed82d40a3d0084ac218c16f0))
* **deploy:** poll docker-publish until terminal state ([#1848](https://github.com/LucasSantana-Dev/Lucky/issues/1848)) ([#1853](https://github.com/LucasSantana-Dev/Lucky/issues/1853)) ([6d45871](https://github.com/LucasSantana-Dev/Lucky/commit/6d45871d7404e98acca99d04b6fde2a66e257d11))
* **deps:** clear new-baseline npm audit findings ([#1871](https://github.com/LucasSantana-Dev/Lucky/issues/1871)) ([8251e61](https://github.com/LucasSantana-Dev/Lucky/commit/8251e610a9808700db2eb4b4ba86bba08f1a48fc))
* **deps:** resolve high-severity npm audit findings ([#1869](https://github.com/LucasSantana-Dev/Lucky/issues/1869)) ([10b4a8c](https://github.com/LucasSantana-Dev/Lucky/commit/10b4a8cbcf6e9a9fb7f713a05100c5449da18a64))

## [2.36.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.36.0...v2.36.1) (2026-07-16)


### Bug Fixes

* **reminders:** loader-agnostic rrule import (unbreak 2.36.0 deploy) ([#1850](https://github.com/LucasSantana-Dev/Lucky/issues/1850)) ([247b532](https://github.com/LucasSantana-Dev/Lucky/commit/247b532f922a4375f1e3dbf62146f65d7a773c87))

## [2.36.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.35.3...v2.36.0) (2026-07-16)


### Features

* **reminders:** recurring reminders (RRULE + timezone) ([#1842](https://github.com/LucasSantana-Dev/Lucky/issues/1842)) ([d36c88c](https://github.com/LucasSantana-Dev/Lucky/commit/d36c88c8be9a03faf42952d598f0f0029fdbc1f7))


### Bug Fixes

* **ci:** harden migration-gate Postgres readiness ([#1846](https://github.com/LucasSantana-Dev/Lucky/issues/1846)) ([#1847](https://github.com/LucasSantana-Dev/Lucky/issues/1847)) ([cb1ced9](https://github.com/LucasSantana-Dev/Lucky/commit/cb1ced9be95d934018b0cc23a80016e1c32b113c))
* **deploy:** use wget not curl for status/notify POSTs ([#1837](https://github.com/LucasSantana-Dev/Lucky/issues/1837)) ([#1844](https://github.com/LucasSantana-Dev/Lucky/issues/1844)) ([e459a41](https://github.com/LucasSantana-Dev/Lucky/commit/e459a4149a573fdefeeeefe771a6851f53b92c1f))

## [2.35.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.35.2...v2.35.3) (2026-07-16)


### Bug Fixes

* **db:** make support_sessions enum migration idempotent + re-runnable ([#1840](https://github.com/LucasSantana-Dev/Lucky/issues/1840)) ([fe20b19](https://github.com/LucasSantana-Dev/Lucky/commit/fe20b19163faa34f54317fef7d14f1043a13cb26))

## [2.35.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.35.1...v2.35.2) (2026-07-16)


### Bug Fixes

* **db:** drop/recreate partial index around support_sessions enum cast ([#1838](https://github.com/LucasSantana-Dev/Lucky/issues/1838)) ([4b35da0](https://github.com/LucasSantana-Dev/Lucky/commit/4b35da048ecfc45a095b559bdabdb125cb08dac5))

## [2.35.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.35.0...v2.35.1) (2026-07-16)


### Bug Fixes

* **deploy:** reconcile auth-config smoke check with production redaction ([#1831](https://github.com/LucasSantana-Dev/Lucky/issues/1831)) ([866e16b](https://github.com/LucasSantana-Dev/Lucky/commit/866e16b3b749f03cf62bb533cc68b0c6453c8d8b))
* **docker:** add direct_url to staging and dev compose for prisma migrations ([#1830](https://github.com/LucasSantana-Dev/Lucky/issues/1830)) ([aa1eefb](https://github.com/LucasSantana-Dev/Lucky/commit/aa1eefb76b42acfd0c41d65ae91debb48b184f22))
* **frontend:** correct site license text apache 2.0 to isc ([#1826](https://github.com/LucasSantana-Dev/Lucky/issues/1826)) ([bdf63fe](https://github.com/LucasSantana-Dev/Lucky/commit/bdf63fe26420cc52923ac2325af139cc16920980))


### Performance Improvements

* **docker:** compile @discordjs/opus once, reuse in prod stage ([#1816](https://github.com/LucasSantana-Dev/Lucky/issues/1816)) ([9e80f12](https://github.com/LucasSantana-Dev/Lucky/commit/9e80f12a1c31cf76283b6e26a14d9e35c5b32893))

## [2.35.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.34.0...v2.35.0) (2026-07-13)


### Features

* **bot:** /bulk-kick — proof-of-pattern for the bulk-* command family ([#1802](https://github.com/LucasSantana-Dev/Lucky/issues/1802)) ([1c11f3e](https://github.com/LucasSantana-Dev/Lucky/commit/1c11f3e71f7491ffd9f392a688010d4088515271))
* **bot:** add lucky_bot_gateway_connected zombie-detection gauge ([#1774](https://github.com/LucasSantana-Dev/Lucky/issues/1774)) ([6cc5287](https://github.com/LucasSantana-Dev/Lucky/commit/6cc528773a1eb5c86b4c516a4436722938b0e3c5))
* **bot:** playback progress bar in nowplaying/songinfo embed ([#1797](https://github.com/LucasSantana-Dev/Lucky/issues/1797)) ([1138b59](https://github.com/LucasSantana-Dev/Lucky/commit/1138b5966a9e3cd0d8b2e06916b08fd448bb5075))
* **bot:** post server-count stats to Top.gg for listing visibility ([#1789](https://github.com/LucasSantana-Dev/Lucky/issues/1789)) ([e8ca6b9](https://github.com/LucasSantana-Dev/Lucky/commit/e8ca6b9625e77a706ee1efd50c9bc68fe7edb482))
* **bot:** temporary support ticket channels (/ticket) ([#1803](https://github.com/LucasSantana-Dev/Lucky/issues/1803)) ([49601a1](https://github.com/LucasSantana-Dev/Lucky/commit/49601a1b3476dbcff5a991d9d6a1b49a89d16116))
* **live-notif:** youtube polling, message ttl cleanup, api backoff ([#1762](https://github.com/LucasSantana-Dev/Lucky/issues/1762)) ([a99b85a](https://github.com/LucasSantana-Dev/Lucky/commit/a99b85ab82c9bf6baed755abb9ff20c767b3d232))
* **remind:** channel and role broadcast reminders ([#1767](https://github.com/LucasSantana-Dev/Lucky/issues/1767)) ([#1807](https://github.com/LucasSantana-Dev/Lucky/issues/1807)) ([83ade79](https://github.com/LucasSantana-Dev/Lucky/commit/83ade79e212577ba1116aeb52e3fcc85441d3229))


### Bug Fixes

* **backend:** artist suggestions 503 not 500 on upstream timeout ([#1787](https://github.com/LucasSantana-Dev/Lucky/issues/1787)) ([eadc20e](https://github.com/LucasSantana-Dev/Lucky/commit/eadc20e88383b9f8531f164e1e7177ae371f1cfc))
* **bot:** guard skipReason telemetry against null prisma client ([#1773](https://github.com/LucasSantana-Dev/Lucky/issues/1773)) ([d73421e](https://github.com/LucasSantana-Dev/Lucky/commit/d73421eb3ada87a538964885f95c576fdef4d483))
* **ci:** stop auto-update workflow racing on merge push ([#1811](https://github.com/LucasSantana-Dev/Lucky/issues/1811)) ([2ddd202](https://github.com/LucasSantana-Dev/Lucky/commit/2ddd202ab1d5ac7770063fe44d2c8af61a2ebc5b))
* **csp:** allow Cloudflare Insights beacon in script-src/connect-src ([#1788](https://github.com/LucasSantana-Dev/Lucky/issues/1788)) ([f20c4cf](https://github.com/LucasSantana-Dev/Lucky/commit/f20c4cfda05851de880810dae15a61ec9c4ab8a9))
* **deps:** bump eslint in lock to satisfy npm@12 ci (unblock release) ([#1809](https://github.com/LucasSantana-Dev/Lucky/issues/1809)) ([68fd0be](https://github.com/LucasSantana-Dev/Lucky/commit/68fd0be168dcd10628c5e6fbba623e3a7d7bdd1d))
* paginate bulk-move message fetch to respect discord api limit ([#1776](https://github.com/LucasSantana-Dev/Lucky/issues/1776)) ([5b5d2fc](https://github.com/LucasSantana-Dev/Lucky/commit/5b5d2fc4892df049f3bb086f5844e31352175814))
* **weekly-digest:** trigger on Sunday and add new-guides RSS section ([#1761](https://github.com/LucasSantana-Dev/Lucky/issues/1761)) ([f429fc6](https://github.com/LucasSantana-Dev/Lucky/commit/f429fc611c18fabc60101d1bb73d3ef5c0ed1fdd))

## [2.34.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.33.1...v2.34.0) (2026-07-10)


### Features

* **twitch:** use Promise.allSettled for per-event subscription error logging ([#1749](https://github.com/LucasSantana-Dev/Lucky/issues/1749)) ([6691305](https://github.com/LucasSantana-Dev/Lucky/commit/669130512380e61c534690e8e84bbb8732f60541))


### Bug Fixes

* **backend:** migrate webhooks to use canonical timingsafekey comparison ([#1747](https://github.com/LucasSantana-Dev/Lucky/issues/1747)) ([eef5aee](https://github.com/LucasSantana-Dev/Lucky/commit/eef5aee4cefa8a322a5f6f2f79a9209c011e246b))
* **backend:** wrap lastfm routes with asynchandler ([#1726](https://github.com/LucasSantana-Dev/Lucky/issues/1726)) ([ce51d86](https://github.com/LucasSantana-Dev/Lucky/commit/ce51d86a63d8c9caf879b0afb45ea83a5a2b347b))
* **batch-move:** graceful attachment-fetch degradation + mid-loop client re-check ([#1750](https://github.com/LucasSantana-Dev/Lucky/issues/1750)) ([f21a0ce](https://github.com/LucasSantana-Dev/Lucky/commit/f21a0cef2797d38f9874b44291ece3e96136ba59))
* **bot:** approve @discordjs/opus install script — P0 music playback outage ([#1757](https://github.com/LucasSantana-Dev/Lucky/issues/1757)) ([9d894e4](https://github.com/LucasSantana-Dev/Lucky/commit/9d894e4cde3730c50e763166b930a26a44b8ba10))
* **ci:** add missing packages field to pnpm-workspace.yaml ([#1760](https://github.com/LucasSantana-Dev/Lucky/issues/1760)) ([a4c585d](https://github.com/LucasSantana-Dev/Lucky/commit/a4c585d2d3227cc92ed3dbb84961ff17bf51564d))
* **ci:** remove pnpm shim from bundle-size workflow ([#1759](https://github.com/LucasSantana-Dev/Lucky/issues/1759)) ([eaf676f](https://github.com/LucasSantana-Dev/Lucky/commit/eaf676f367ecbfe4e12a8daf887505177caacf3a))
* **deploy:** increase validation timeout to 10min ([#1743](https://github.com/LucasSantana-Dev/Lucky/issues/1743)) ([07891ec](https://github.com/LucasSantana-Dev/Lucky/commit/07891eca1a22eab97b7c050656a6b26d287cf52f))
* **docker:** copy+chown [@prisma](https://github.com/prisma) engines in production-backend — P0 deploy pipeline blocker ([#1758](https://github.com/LucasSantana-Dev/Lucky/issues/1758)) ([a70d0e8](https://github.com/LucasSantana-Dev/Lucky/commit/a70d0e875c8a5b091b173bf8f6cce1cfaec7776a))
* eliminate mock state pollution in bot tests and remove resetMocks config ([#1741](https://github.com/LucasSantana-Dev/Lucky/issues/1741)) ([2e5fd94](https://github.com/LucasSantana-Dev/Lucky/commit/2e5fd940fee7d37c0521efcb1f07957f5cfc8429))
* **frontend:** prevent state updates after unmount ([#1748](https://github.com/LucasSantana-Dev/Lucky/issues/1748)) ([f4e7c45](https://github.com/LucasSantana-Dev/Lucky/commit/f4e7c458122d950de68ff8c02a9acf90692de0bb))
* pin file-type to resolve CI flake [#1740](https://github.com/LucasSantana-Dev/Lucky/issues/1740) ([#1753](https://github.com/LucasSantana-Dev/Lucky/issues/1753)) ([6b8e527](https://github.com/LucasSantana-Dev/Lucky/commit/6b8e52794236f3f84f2e3f75366df8f35846efab))
* reduce Jest maxWorkers and add DB pool config for test stability ([#1751](https://github.com/LucasSantana-Dev/Lucky/issues/1751)) ([cfead33](https://github.com/LucasSantana-Dev/Lucky/commit/cfead333e2a64f369b3aa51fdef79e990775c222))
* use fake timers in ReminderService.spec to prevent race condition ([#1745](https://github.com/LucasSantana-Dev/Lucky/issues/1745)) ([ba2908c](https://github.com/LucasSantana-Dev/Lucky/commit/ba2908c3ddce2bdbbf1357f3cd728ab001e35ad6))

## [2.33.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.33.0...v2.33.1) (2026-07-09)


### Bug Fixes

* **backend:** await session destroy before logout response ([#1721](https://github.com/LucasSantana-Dev/Lucky/issues/1721)) ([b1f0c19](https://github.com/LucasSantana-Dev/Lucky/commit/b1f0c19f6b74f82fd144cd86b88795ab28ed47dd))
* **docker:** chown [@prisma](https://github.com/prisma) so bot can write migrate engine ([#1734](https://github.com/LucasSantana-Dev/Lucky/issues/1734)) ([#1735](https://github.com/LucasSantana-Dev/Lucky/issues/1735)) ([901e0fd](https://github.com/LucasSantana-Dev/Lucky/commit/901e0fdd08b3aef643307e9a6d2a0c0d18a07d91))
* update CONTEXT.md reference in domain.md ([#1744](https://github.com/LucasSantana-Dev/Lucky/issues/1744)) ([c92aa26](https://github.com/LucasSantana-Dev/Lucky/commit/c92aa26cb015bce1ec99d0077a9902dec56d6ed8))
* **webhook:** add curl to webhook container ([#1742](https://github.com/LucasSantana-Dev/Lucky/issues/1742)) ([50d9500](https://github.com/LucasSantana-Dev/Lucky/commit/50d95008c519e7d6179e780c99cb824b20c6f26d))

## [2.33.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.32.3...v2.33.0) (2026-07-09)


### Features

* **autoplay:** add implicit-dislike-penalty signal ([#1374](https://github.com/LucasSantana-Dev/Lucky/issues/1374)) ([593c0ad](https://github.com/LucasSantana-Dev/Lucky/commit/593c0ada5b732b4a48d63204c8e849c4b5057677))
* **autoplay:** add recency-decay signal for queue diversity ([#1376](https://github.com/LucasSantana-Dev/Lucky/issues/1376)) ([b85e2a0](https://github.com/LucasSantana-Dev/Lucky/commit/b85e2a0f5d79efd04590d17db58faee5f5a50d38))
* **autoplay:** boost candidates for frequently replayed tracks ([#1370](https://github.com/LucasSantana-Dev/Lucky/issues/1370)) ([215edea](https://github.com/LucasSantana-Dev/Lucky/commit/215edea22b8e99ab114f3450323a5f5de61ce6fb))
* **autoplay:** guild opt-out toggle for sertanejo veto ([#1087](https://github.com/LucasSantana-Dev/Lucky/issues/1087)) ([#1373](https://github.com/LucasSantana-Dev/Lucky/issues/1373)) ([6cb5588](https://github.com/LucasSantana-Dev/Lucky/commit/6cb55883f850aca68f4a6d5c2d5a3e5b492df8d5))
* **autoplay:** guild-scope implicit dislike for autoplay skips ([#1578](https://github.com/LucasSantana-Dev/Lucky/issues/1578)) ([70b8596](https://github.com/LucasSantana-Dev/Lucky/commit/70b8596e7d4a0de5468e701f111c288aef9abe35))
* **autoplay:** hit@k eval harness for recommendation scoring ([#1577](https://github.com/LucasSantana-Dev/Lucky/issues/1577)) ([2a0c6c4](https://github.com/LucasSantana-Dev/Lucky/commit/2a0c6c43f83fc5bf2f552549f3dfc832aeb8a95f))
* **autoplay:** instrument outcome eval to disambiguate [#1275](https://github.com/LucasSantana-Dev/Lucky/issues/1275) ([#1491](https://github.com/LucasSantana-Dev/Lucky/issues/1491)) ([1921ab5](https://github.com/LucasSantana-Dev/Lucky/commit/1921ab58ac8de1826fe73a931a02a9a5bf9c7541))
* **autoplay:** quick-wins batch — mood-cache clear, provider telemetry, accept-rate ([#1090](https://github.com/LucasSantana-Dev/Lucky/issues/1090) [#1083](https://github.com/LucasSantana-Dev/Lucky/issues/1083) [#1086](https://github.com/LucasSantana-Dev/Lucky/issues/1086)) ([#1102](https://github.com/LucasSantana-Dev/Lucky/issues/1102)) ([7d7e4f5](https://github.com/LucasSantana-Dev/Lucky/commit/7d7e4f5451a67eac311c72270e9fe59c7aa4ff98))
* **backend:** add zod validation to artists and toggles routes ([#1189](https://github.com/LucasSantana-Dev/Lucky/issues/1189)) ([#1334](https://github.com/LucasSantana-Dev/Lucky/issues/1334)) ([b59fb35](https://github.com/LucasSantana-Dev/Lucky/commit/b59fb35244d9f1712d0730035c154ba471e34544))
* **backend:** dedup key for support-report intake ([#1319](https://github.com/LucasSantana-Dev/Lucky/issues/1319)) ([#1328](https://github.com/LucasSantana-Dev/Lucky/issues/1328)) ([4d95307](https://github.com/LucasSantana-Dev/Lucky/commit/4d9530762e37c97440e2e6a6957886ff41fcc1b6))
* **backend:** move session store from Redis to Postgres ([#1111](https://github.com/LucasSantana-Dev/Lucky/issues/1111)) ([#1396](https://github.com/LucasSantana-Dev/Lucky/issues/1396)) ([ff5e0b6](https://github.com/LucasSantana-Dev/Lucky/commit/ff5e0b684aa369a208a3e01d9c9a8c4cc53e4308))
* **backend:** read-only guild members/roles service endpoints ([#1691](https://github.com/LucasSantana-Dev/Lucky/issues/1691)) ([fd04b6e](https://github.com/LucasSantana-Dev/Lucky/commit/fd04b6ef5f8a1609a468bb97f43213df488af8a8))
* **backend:** request-id correlation middleware for [#1286](https://github.com/LucasSantana-Dev/Lucky/issues/1286) ([#1417](https://github.com/LucasSantana-Dev/Lucky/issues/1417)) ([671ed4c](https://github.com/LucasSantana-Dev/Lucky/commit/671ed4c90471670f68346b493eade85d55a92ee9))
* **backend:** support intake + admin routes + staff notification ([#1241](https://github.com/LucasSantana-Dev/Lucky/issues/1241)) ([280faeb](https://github.com/LucasSantana-Dev/Lucky/commit/280faeb983e02ae498960cb98b1ca10e7f44af2f))
* **backend:** wire moderation executor into GuildAutomationExecutionService ([#1066](https://github.com/LucasSantana-Dev/Lucky/issues/1066)) ([43ed8db](https://github.com/LucasSantana-Dev/Lucky/commit/43ed8db3906c826d8f01738fc5a49052c7f94862))
* **batch:** batch-operation framework + bulk-move-messages flagship ([#1564](https://github.com/LucasSantana-Dev/Lucky/issues/1564)) ([9d11bf5](https://github.com/LucasSantana-Dev/Lucky/commit/9d11bf5d985dc9765b75eecb0bc798e2fe0c6443))
* **bot:** /vaga command builds job posts with auto-tagged roles ([#1682](https://github.com/LucasSantana-Dev/Lucky/issues/1682)) ([963e457](https://github.com/LucasSantana-Dev/Lucky/commit/963e457af6402437b10138124052df524af37a99))
* **bot:** add RSS bridge service for Criativaria guides ([#1608](https://github.com/LucasSantana-Dev/Lucky/issues/1608)) ([2807cad](https://github.com/LucasSantana-Dev/Lucky/commit/2807cada542424d3e4b15eaf76ec56d6b7250c8a))
* **bot:** add weekly community digest service ([#1609](https://github.com/LucasSantana-Dev/Lucky/issues/1609)) ([2a653bf](https://github.com/LucasSantana-Dev/Lucky/commit/2a653bff32f3e5afa15cb73aae4d41e0476da859))
* **bot:** afk status with mention replies ([#1689](https://github.com/LucasSantana-Dev/Lucky/issues/1689)) ([d8b5ba1](https://github.com/LucasSantana-Dev/Lucky/commit/d8b5ba101ea69033f18d9236481c9f8225867f08))
* **bot:** criativaria live twitch notification (poll every 2 min) ([#1613](https://github.com/LucasSantana-Dev/Lucky/issues/1613)) ([e1d10b6](https://github.com/LucasSantana-Dev/Lucky/commit/e1d10b6efa7dd570867f4e678e9d0f6e30368bf7))
* **bot:** extend mod-log posting, fix twitch startup silence ([#1698](https://github.com/LucasSantana-Dev/Lucky/issues/1698)) ([fb48065](https://github.com/LucasSantana-Dev/Lucky/commit/fb4806554220e604094aee1e27a498376ad566ff))
* **bot:** instrument serversetup criativaria invocations ([#1288](https://github.com/LucasSantana-Dev/Lucky/issues/1288)) ([#1390](https://github.com/LucasSantana-Dev/Lucky/issues/1390)) ([c37f021](https://github.com/LucasSantana-Dev/Lucky/commit/c37f021f3c28a13a6a58ed2529dcc5e3269892b1))
* **bot:** persistent giveaways with reaction entry ([#1690](https://github.com/LucasSantana-Dev/Lucky/issues/1690)) ([b715af9](https://github.com/LucasSantana-Dev/Lucky/commit/b715af9df16ad016eaa7feda5f6e287d2b441933))
* **bot:** post moderation case embeds to the mod-log channel ([#1696](https://github.com/LucasSantana-Dev/Lucky/issues/1696)) ([884da0f](https://github.com/LucasSantana-Dev/Lucky/commit/884da0fc5d8d689751c02ab4546911d11dc11fb8))
* **bot:** reminders with /remind and delivery scheduler ([#1686](https://github.com/LucasSantana-Dev/Lucky/issues/1686)) ([1228290](https://github.com/LucasSantana-Dev/Lucky/commit/12282903a07538c75869c5eabb24f2823fb7411d))
* **bot:** smart custom commands via generic command-kind seam (ADR 2026-07-03) ([#1684](https://github.com/LucasSantana-Dev/Lucky/issues/1684)) ([f0c446c](https://github.com/LucasSantana-Dev/Lucky/commit/f0c446c5dad1ab343b9a8df57f7b89ea3eaccaa2))
* **bot:** starboard seeding and one-time first-star dm ([#1685](https://github.com/LucasSantana-Dev/Lucky/issues/1685)) ([e12e2e4](https://github.com/LucasSantana-Dev/Lucky/commit/e12e2e4e18a1d5fc256c1c83b818384c8366fe60))
* **bot:** surface support url + correlation id in command error embeds ([#1240](https://github.com/LucasSantana-Dev/Lucky/issues/1240)) ([1cc004b](https://github.com/LucasSantana-Dev/Lucky/commit/1cc004bcd4d14a36dc7c6d31442c6264972cdc24))
* **bot:** utility join-onboarding message + in-bot growth adr ([#1506](https://github.com/LucasSantana-Dev/Lucky/issues/1506)) ([0a23775](https://github.com/LucasSantana-Dev/Lucky/commit/0a23775cdb458479e0e1b23ad1e42679d6036d57))
* **dashboard:** add role groups management page ([#1678](https://github.com/LucasSantana-Dev/Lucky/issues/1678)) ([bb8bc2c](https://github.com/LucasSantana-Dev/Lucky/commit/bb8bc2c9d2e2a0dd2cccd3ff690c16531a576016))
* **dashboard:** reaction roles create and delete ([c5c351c](https://github.com/LucasSantana-Dev/Lucky/commit/c5c351cddeb494cbcebce5448f96538bd8f97954))
* **dashboard:** refresh, single server switcher, i18n, avatar+cursor ([#1546](https://github.com/LucasSantana-Dev/Lucky/issues/1546)) ([abda321](https://github.com/LucasSantana-Dev/Lucky/commit/abda3219eb4e5fdbb376b619cf3ab99f390fdefc))
* **db:** add check constraints on guild_settings bounds ([#1124](https://github.com/LucasSantana-Dev/Lucky/issues/1124)) ([#1338](https://github.com/LucasSantana-Dev/Lucky/issues/1338)) ([a7c7400](https://github.com/LucasSantana-Dev/Lucky/commit/a7c74007bbb0df43e45e88de52971e3858ee729a))
* **deploy:** SHA-pinned deploys + auto-rollback on health failure ([#1230](https://github.com/LucasSantana-Dev/Lucky/issues/1230)) ([e24f128](https://github.com/LucasSantana-Dev/Lucky/commit/e24f1284d89edc9a8a72cb2135df580c8f7467a7))
* **frontend:** add music surface pages and components ([bb40e9c](https://github.com/LucasSantana-Dev/Lucky/commit/bb40e9c667a79bfd588b1fc13a61b55c457c2fd8))
* **frontend:** add ServerLogs + ServerSettings UI pages ([#965](https://github.com/LucasSantana-Dev/Lucky/issues/965)) ([89961d3](https://github.com/LucasSantana-Dev/Lucky/commit/89961d324aed39001737e1f9873b7def200aaa65))
* growth surfaces — /invite, landing SEO + CTA, guild telemetry ([#1494](https://github.com/LucasSantana-Dev/Lucky/issues/1494)) ([205876d](https://github.com/LucasSantana-Dev/Lucky/commit/205876d4ad9ba415840abc4207ca9ac98a99e7f4))
* guild integrations pack ([#1669](https://github.com/LucasSantana-Dev/Lucky/issues/1669)) ([64a41a4](https://github.com/LucasSantana-Dev/Lucky/commit/64a41a48a1147b06ca18e36cbd5f9a4551321d23))
* **guild-automation:** wire AutoMessages executor into execution service ([#906](https://github.com/LucasSantana-Dev/Lucky/issues/906)) ([#950](https://github.com/LucasSantana-Dev/Lucky/issues/950)) ([b5e444b](https://github.com/LucasSantana-Dev/Lucky/commit/b5e444b20dc836cf2fc29c6d70ccb67c7ac2ae9e))
* **infra:** homelab staging environment for visual PR review ([#1547](https://github.com/LucasSantana-Dev/Lucky/issues/1547)) ([c15fa38](https://github.com/LucasSantana-Dev/Lucky/commit/c15fa388a61db9d1c3cfe880885f32d6020a629d))
* **levels:** show member display names on leaderboard, not raw ids ([eb0d700](https://github.com/LucasSantana-Dev/Lucky/commit/eb0d7009a0519bb6c00f6dcab2865c7c571779ce))
* **logs:** async context propagation, discord alerts, noise filtering ([#1510](https://github.com/LucasSantana-Dev/Lucky/issues/1510)) ([a952c54](https://github.com/LucasSantana-Dev/Lucky/commit/a952c5400518f29c650abb286fada80caf34f2cd))
* **moderation:** move a message to another channel via right-click ([#1516](https://github.com/LucasSantana-Dev/Lucky/issues/1516)) ([9822893](https://github.com/LucasSantana-Dev/Lucky/commit/98228930177479a078016c1c20e1ba43d393b7fd))
* **music:** add previous-track command end to end ([#1239](https://github.com/LucasSantana-Dev/Lucky/issues/1239)) ([#1347](https://github.com/LucasSantana-Dev/Lucky/issues/1347)) ([7771167](https://github.com/LucasSantana-Dev/Lucky/commit/7771167e7cc1534c561d6bad3cfbd2bcf85e261f))
* **observability:** alert on redis control publish failures ([#1401](https://github.com/LucasSantana-Dev/Lucky/issues/1401)) ([6e46cd7](https://github.com/LucasSantana-Dev/Lucky/commit/6e46cd7ab193dedbff4a7b62ac0c6060489a4607))
* **observability:** capture escaping errors to Sentry at chokepoints ([#1229](https://github.com/LucasSantana-Dev/Lucky/issues/1229)) ([9448de4](https://github.com/LucasSantana-Dev/Lucky/commit/9448de4b2a4c41145a3db443faff3df1e5dae1b1))
* **observability:** deploy markers, heartbeat, alerts (Layers 1-3) ([#1103](https://github.com/LucasSantana-Dev/Lucky/issues/1103)) ([24568c0](https://github.com/LucasSantana-Dev/Lucky/commit/24568c02af1b802624d08f184fa64dcadcc413b3))
* **queue:** queueResolver telemetry pilot ([#1084](https://github.com/LucasSantana-Dev/Lucky/issues/1084)) ([#1100](https://github.com/LucasSantana-Dev/Lucky/issues/1100)) ([527609a](https://github.com/LucasSantana-Dev/Lucky/commit/527609a86a3f1b67bda3dbf8b62b371213dc77ff))
* **reaction-roles:** editable form, emoji picker, formatting, media, export/import ([#1544](https://github.com/LucasSantana-Dev/Lucky/issues/1544)) ([ac5e0e9](https://github.com/LucasSantana-Dev/Lucky/commit/ac5e0e988a27468eb75ace887795ed80c2d75b5f))
* **role-groups:** composite add-styled-role v1 ([#1557](https://github.com/LucasSantana-Dev/Lucky/issues/1557)) ([c869811](https://github.com/LucasSantana-Dev/Lucky/commit/c8698117666b066f4f7aa5ad5bc38602321e6cd7))
* **security:** add security headers + csp report-only ([#1283](https://github.com/LucasSantana-Dev/Lucky/issues/1283)) ([#1315](https://github.com/LucasSantana-Dev/Lucky/issues/1315)) ([7413a1c](https://github.com/LucasSantana-Dev/Lucky/commit/7413a1cebe733cd62f583ed197cd3bba50428e82))
* **security:** collect CSP violations via report-uri sink ([#1283](https://github.com/LucasSantana-Dev/Lucky/issues/1283)) ([#1415](https://github.com/LucasSantana-Dev/Lucky/issues/1415)) ([6f68aa3](https://github.com/LucasSantana-Dev/Lucky/commit/6f68aa31b8d9a9582e36de85c77e32d58d8adfd5))
* service announce endpoint with timing-safe key + channel allowlist ([#1681](https://github.com/LucasSantana-Dev/Lucky/issues/1681)) ([3fbf022](https://github.com/LucasSantana-Dev/Lucky/commit/3fbf02256d8aed9fb4df067dcba7d87389317acb))
* **settings:** add Discord role management page (CRUD + bulk-delete) ([#1524](https://github.com/LucasSantana-Dev/Lucky/issues/1524)) ([7db3ca2](https://github.com/LucasSantana-Dev/Lucky/commit/7db3ca240dba8906cb2247266c806c1a178c58fe))
* **shared:** add reactionroles executor (capture/diff/apply) ([142882c](https://github.com/LucasSantana-Dev/Lucky/commit/142882cbe8cc23e12c6c183abd965d25231e1d4c))
* **shared:** support report foundation ([#1223](https://github.com/LucasSantana-Dev/Lucky/issues/1223)) ([#1228](https://github.com/LucasSantana-Dev/Lucky/issues/1228)) ([77258bc](https://github.com/LucasSantana-Dev/Lucky/commit/77258bc47c26dd58978112882a2793944d0b78e4))
* skip-reason telemetry via emoji reactions on now-playing ([#1377](https://github.com/LucasSantana-Dev/Lucky/issues/1377)) ([5b1959f](https://github.com/LucasSantana-Dev/Lucky/commit/5b1959fd96057c396baf17f9929e6a32f9737eed))
* **staging:** opt-in test bot for pre-merge live smoke ([#1692](https://github.com/LucasSantana-Dev/Lucky/issues/1692)) ([c54eaba](https://github.com/LucasSantana-Dev/Lucky/commit/c54eabab1525d04297b6241eba7ea979826159b1))
* **twitch:** add stream.offline, channel.update and channel.raid EventSub events ([#1531](https://github.com/LucasSantana-Dev/Lucky/issues/1531)) ([b05a9cf](https://github.com/LucasSantana-Dev/Lucky/commit/b05a9cfeab0fb6e389a70171e5e2264ae8a7577f))
* **twitch:** follower and subscriber role sync ([#1509](https://github.com/LucasSantana-Dev/Lucky/issues/1509)) ([d353bc0](https://github.com/LucasSantana-Dev/Lucky/commit/d353bc068614da2310bf50393a3b321842bb8044))
* **ui:** community pages — Starboard and Levels as connected components ([fafa2ac](https://github.com/LucasSantana-Dev/Lucky/commit/fafa2ac225ba6af8c903acfda8bf45abed865606))
* **web:** per-route seo metadata + sitemap, robots, og-image ([79a5f0d](https://github.com/LucasSantana-Dev/Lucky/commit/79a5f0d88e2e9e5102822e9ff34222b280e082c2)), closes [#1131](https://github.com/LucasSantana-Dev/Lucky/issues/1131) [#1132](https://github.com/LucasSantana-Dev/Lucky/issues/1132)
* **web:** public /support form + admin report view + error-state wiring ([#1245](https://github.com/LucasSantana-Dev/Lucky/issues/1245)) ([19d855e](https://github.com/LucasSantana-Dev/Lucky/commit/19d855e50ce7332280a7ae3e91f9bf8650c5ea21))


### Bug Fixes

* add missing fetch timeouts to GuildService Discord API calls ([#1641](https://github.com/LucasSantana-Dev/Lucky/issues/1641)) ([a8a57d5](https://github.com/LucasSantana-Dev/Lucky/commit/a8a57d5b780e900e0fa856804910ef8e3ed67d7a))
* add timeouts to unbounded external fetch calls ([#1333](https://github.com/LucasSantana-Dev/Lucky/issues/1333)) ([38dde55](https://github.com/LucasSantana-Dev/Lucky/commit/38dde55fb8631185fed7e3e025d94362fef68e13))
* **api:** wrap automod + moderation settings responses as { settings } ([#1142](https://github.com/LucasSantana-Dev/Lucky/issues/1142)) ([04893fd](https://github.com/LucasSantana-Dev/Lucky/commit/04893fd55ef570eca5e8a0682798639a9b1b40e7))
* auth loop between web dashboard and api subdomains ([572e320](https://github.com/LucasSantana-Dev/Lucky/commit/572e320ef803d195a96eb0f66ec42445f73a1931))
* **auth:** log session lookup failures in optional auth ([#1286](https://github.com/LucasSantana-Dev/Lucky/issues/1286)) ([ff2b3ab](https://github.com/LucasSantana-Dev/Lucky/commit/ff2b3ab9f3f06dd3b81194f4e3e3f8a113f523f5))
* **automod:** remove dead warn/mute/kick/ban switch cases ([#1511](https://github.com/LucasSantana-Dev/Lucky/issues/1511)) ([8ec8ed7](https://github.com/LucasSantana-Dev/Lucky/commit/8ec8ed76cbba1e30442fe17c9f15aa9ccf494dff))
* **autoplay:** capture skip rejections (symmetric completion threshold) ([#1276](https://github.com/LucasSantana-Dev/Lucky/issues/1276)) ([c282414](https://github.com/LucasSantana-Dev/Lucky/commit/c282414346bf6c2247ed5d8a22c0c9bfcc5fdeb2))
* **autoplay:** key track start-time per track, not per guild ([#1275](https://github.com/LucasSantana-Dev/Lucky/issues/1275)) ([#1483](https://github.com/LucasSantana-Dev/Lucky/issues/1483)) ([0853a90](https://github.com/LucasSantana-Dev/Lucky/commit/0853a90412ed64c6e9cec7732311e5648cdb49f1))
* **autoplay:** prevent over-queueing; ensure evicted recs get terminal events ([#1589](https://github.com/LucasSantana-Dev/Lucky/issues/1589)) ([815d763](https://github.com/LucasSantana-Dev/Lucky/commit/815d763329d60580f8034232b606d7d0b2814684))
* **autoplay:** provenance-aware genre guards open the seed neighborhood ([#1272](https://github.com/LucasSantana-Dev/Lucky/issues/1272)) ([405af1e](https://github.com/LucasSantana-Dev/Lucky/commit/405af1eae055f661a42310717c39adab6aa220a4))
* **autoplay:** weight popularity over name similarity in similar mode ([#1273](https://github.com/LucasSantana-Dev/Lucky/issues/1273)) ([cb24a7e](https://github.com/LucasSantana-Dev/Lucky/commit/cb24a7e9c6993b72be780c72710c524459f591d6))
* **backend:** add validateparams to forums route guildid and slug ([#1602](https://github.com/LucasSantana-Dev/Lucky/issues/1602)) ([a7102f4](https://github.com/LucasSantana-Dev/Lucky/commit/a7102f4c5f54405af37d631bfd45506b8cef4615))
* **backend:** assert required env vars at startup and fail fast ([#1169](https://github.com/LucasSantana-Dev/Lucky/issues/1169)) ([107e235](https://github.com/LucasSantana-Dev/Lucky/commit/107e235d6b22d7097dd67980b5944ad1bc138c65))
* **backend:** bound pagination limit on leaderboard + starboard entries ([#1307](https://github.com/LucasSantana-Dev/Lucky/issues/1307)) ([c2b5cbe](https://github.com/LucasSantana-Dev/Lucky/commit/c2b5cbe2beceb2dc5761f74fb63eda03790de5d7))
* **backend:** degrade gracefully on external fetch timeouts ([#1342](https://github.com/LucasSantana-Dev/Lucky/issues/1342)) ([#1345](https://github.com/LucasSantana-Dev/Lucky/issues/1345)) ([5de7b69](https://github.com/LucasSantana-Dev/Lucky/commit/5de7b694e7215fd979ef506f66cb7d1f91067249))
* **backend:** enforce discord snowflake validation on all guild routes ([#1172](https://github.com/LucasSantana-Dev/Lucky/issues/1172)) ([ec25670](https://github.com/LucasSantana-Dev/Lucky/commit/ec25670ea76a571c96ad20fc4e7df72d9ecf8255))
* **backend:** guard timingsafeequal against length mismatch in lastfm route ([#1719](https://github.com/LucasSantana-Dev/Lucky/issues/1719)) ([6d58671](https://github.com/LucasSantana-Dev/Lucky/commit/6d586711c804be9f66199338330ca0746c4e8fe5))
* **backend:** harden role + reaction-role write-path error handling ([#1543](https://github.com/LucasSantana-Dev/Lucky/issues/1543)) ([18a36ba](https://github.com/LucasSantana-Dev/Lucky/commit/18a36ba673ffaa6e5a0f1d35f28bcd62a1c9c64c))
* **backend:** log swallowed spotify search errors ([#1285](https://github.com/LucasSantana-Dev/Lucky/issues/1285)) ([#1318](https://github.com/LucasSantana-Dev/Lucky/issues/1318)) ([72a7431](https://github.com/LucasSantana-Dev/Lucky/commit/72a74317105f6ae6aedb817344f79bcf0a16b373))
* **backend:** propagate db errors from deleteReactionRoleMessage ([#1604](https://github.com/LucasSantana-Dev/Lucky/issues/1604)) ([b36fad0](https://github.com/LucasSantana-Dev/Lucky/commit/b36fad097822dd8013b02e5fd21d2cb536bab317))
* **backend:** replayed named creates return existing row ([#1320](https://github.com/LucasSantana-Dev/Lucky/issues/1320)) ([#1326](https://github.com/LucasSantana-Dev/Lucky/issues/1326)) ([be2b30c](https://github.com/LucasSantana-Dev/Lucky/commit/be2b30cdb69ad8d94665eb8ae2afb93c325bd5ce))
* **backend:** restrict cors allowlist to first-party hosts ([#1247](https://github.com/LucasSantana-Dev/Lucky/issues/1247)) ([6021120](https://github.com/LucasSantana-Dev/Lucky/commit/602112012a2e42b0a0cbb7e5d1d2aa4299d9d7c1))
* **backend:** validate guildId snowflake on all 18 music routes ([#1297](https://github.com/LucasSantana-Dev/Lucky/issues/1297)) ([b93cfb5](https://github.com/LucasSantana-Dev/Lucky/commit/b93cfb565288a36bb9c0cbb36640eadb874505d6))
* **backend:** wrap Spotify routes in asyncHandler ([#1184](https://github.com/LucasSantana-Dev/Lucky/issues/1184)) ([#1219](https://github.com/LucasSantana-Dev/Lucky/issues/1219)) ([a3be33b](https://github.com/LucasSantana-Dev/Lucky/commit/a3be33bceca656ff76325b3a7a10e53e4af83058))
* **batch:** bullmq worker requires maxretriesperrequest null redis ([#1665](https://github.com/LucasSantana-Dev/Lucky/issues/1665)) ([f5adffe](https://github.com/LucasSantana-Dev/Lucky/commit/f5adffe8f17df02362ac34d619ad35836706e614))
* **bot:** accurate reply when previous button has no history ([#1191](https://github.com/LucasSantana-Dev/Lucky/issues/1191)) ([#1331](https://github.com/LucasSantana-Dev/Lucky/issues/1331)) ([eb9b2ea](https://github.com/LucasSantana-Dev/Lucky/commit/eb9b2ea28b1f0581910f73833e09caec41f50f34))
* **bot:** bound all Spotify API fetches with an 8s abort deadline ([#1302](https://github.com/LucasSantana-Dev/Lucky/issues/1302)) ([b283159](https://github.com/LucasSantana-Dev/Lucky/commit/b2831594ecc1d456d6f683e89a2b22a996b9beb7))
* **bot:** capture failed error-replies to Sentry in interaction handler ([#1175](https://github.com/LucasSantana-Dev/Lucky/issues/1175)) ([45665c2](https://github.com/LucasSantana-Dev/Lucky/commit/45665c2aff006ab26c8c0d6a3e2658df36d66aba))
* **bot:** catch floating promises in setTimeout callbacks ([#1210](https://github.com/LucasSantana-Dev/Lucky/issues/1210)) ([#1218](https://github.com/LucasSantana-Dev/Lucky/issues/1218)) ([8e790f9](https://github.com/LucasSantana-Dev/Lucky/commit/8e790f95f321da6b6e32206c4d29600dffef9401))
* **bot:** catch resume errors in skip delayed play ([#1353](https://github.com/LucasSantana-Dev/Lucky/issues/1353)) ([#1354](https://github.com/LucasSantana-Dev/Lucky/issues/1354)) ([c2d2758](https://github.com/LucasSantana-Dev/Lucky/commit/c2d275872fbab168a1e7c603ca415ab3d3284c27))
* **bot:** catch settings fetch errors in idle disconnect scheduling ([#1361](https://github.com/LucasSantana-Dev/Lucky/issues/1361)) ([61b82e4](https://github.com/LucasSantana-Dev/Lucky/commit/61b82e4ce2f6f016b22ed5b0f6b672a4da55f0cb))
* **bot:** clear presence rotation interval on shutdown ([#1171](https://github.com/LucasSantana-Dev/Lucky/issues/1171)) ([c6d35f5](https://github.com/LucasSantana-Dev/Lucky/commit/c6d35f5dee0a520b31ca51e7d0ad51105c09ad92))
* **bot:** collect /vaga descricao via modal, not a single-line option ([#1701](https://github.com/LucasSantana-Dev/Lucky/issues/1701)) ([ba20cd8](https://github.com/LucasSantana-Dev/Lucky/commit/ba20cd8f0857983e0f0765e16cf91722ba568e6c))
* **bot:** dead-man heartbeat + exit on fatal init failure ([#1656](https://github.com/LucasSantana-Dev/Lucky/issues/1656)) ([e379f5f](https://github.com/LucasSantana-Dev/Lucky/commit/e379f5f8bd62cfa6173cd514f1c83b5ef2080c65))
* **bot:** expand SoundCloud short links before discord-player resolution ([#1177](https://github.com/LucasSantana-Dev/Lucky/issues/1177)) ([ff84610](https://github.com/LucasSantana-Dev/Lucky/commit/ff84610786cfffbd3c106d168aad475543e32d16))
* **bot:** extend graceful bot-perm guard to mgmt + automod ([#1502](https://github.com/LucasSantana-Dev/Lucky/issues/1502)) ([1ee510d](https://github.com/LucasSantana-Dev/Lucky/commit/1ee510dd3773d7f55d5a0b7d7e2be7bc0e027c17))
* **bot:** graceful bot-permission guard + moderation pilot ([#1498](https://github.com/LucasSantana-Dev/Lucky/issues/1498)) ([#1499](https://github.com/LucasSantana-Dev/Lucky/issues/1499)) ([e2664ce](https://github.com/LucasSantana-Dev/Lucky/commit/e2664ce97b6d99a63521036d3d4b5dbd0a051878))
* **bot:** ground autoplay on seed similarity + genre-condition scoring ([#1268](https://github.com/LucasSantana-Dev/Lucky/issues/1268)) ([aeacbc6](https://github.com/LucasSantana-Dev/Lucky/commit/aeacbc61ce2618159d56333c22943777febf2dba))
* **bot:** harden youtube extractor registration ([#1468](https://github.com/LucasSantana-Dev/Lucky/issues/1468)) ([#1472](https://github.com/LucasSantana-Dev/Lucky/issues/1472)) ([2e7f1bb](https://github.com/LucasSantana-Dev/Lucky/commit/2e7f1bbec46aab6d68d19aa07a4a503027d304bd))
* **bot:** healthcheck gateway readiness instead of redis tcp ping ([#1047](https://github.com/LucasSantana-Dev/Lucky/issues/1047)) ([5ce2514](https://github.com/LucasSantana-Dev/Lucky/commit/5ce2514d5fe6b73b8f1c869a63544e7f02977cb1))
* **bot:** lastfm-similar score crushed ~100x by match/100 ([#1269](https://github.com/LucasSantana-Dev/Lucky/issues/1269)) ([f6bba72](https://github.com/LucasSantana-Dev/Lucky/commit/f6bba729f3943edfb2e370015d93dc4b6a58d83b))
* **bot:** process threadcreate regardless of newlycreated flag ([#1606](https://github.com/LucasSantana-Dev/Lucky/issues/1606)) ([be08786](https://github.com/LucasSantana-Dev/Lucky/commit/be08786eeac2b1213a58f1487d7d5b5eba53686a))
* **bot:** queue summary position is milliseconds, not seconds ([#1202](https://github.com/LucasSantana-Dev/Lucky/issues/1202)) ([#1330](https://github.com/LucasSantana-Dev/Lucky/issues/1330)) ([efa9800](https://github.com/LucasSantana-Dev/Lucky/commit/efa98005cafc9e4cbacfcd8cc7f28b7bd5e26b6e))
* **bot:** reject timeout in session restore race instead of resolving null ([#1170](https://github.com/LucasSantana-Dev/Lucky/issues/1170)) ([2456fb9](https://github.com/LucasSantana-Dev/Lucky/commit/2456fb9bc38c291c870e244e42ebbc26d119acdd))
* **bot:** skip startup session restore into empty voice channel ([#1469](https://github.com/LucasSantana-Dev/Lucky/issues/1469)) ([dbcc08c](https://github.com/LucasSantana-Dev/Lucky/commit/dbcc08ce511b0f19b1bc2c490c584113485e59b3))
* **bot:** startup session restore scans postgres, not redis ([#1119](https://github.com/LucasSantana-Dev/Lucky/issues/1119)) ([2636ba1](https://github.com/LucasSantana-Dev/Lucky/commit/2636ba1f8b0e379f7c3068778055cb6e643a9b0d))
* **bot:** stop all schedulers/timers on shutdown ([#1197](https://github.com/LucasSantana-Dev/Lucky/issues/1197)) ([#1205](https://github.com/LucasSantana-Dev/Lucky/issues/1205)) ([7180579](https://github.com/LucasSantana-Dev/Lucky/commit/71805799de105dd1cf33e158c958857035d502cc))
* **bot:** tear down Discord client on initializer step failure ([#1180](https://github.com/LucasSantana-Dev/Lucky/issues/1180)) ([d81ac68](https://github.com/LucasSantana-Dev/Lucky/commit/d81ac683a3235a1b3fe39fa39eccb7aa971ce52a))
* **bot:** thread real Client into endGiveaway ([#1383](https://github.com/LucasSantana-Dev/Lucky/issues/1383)) ([#1388](https://github.com/LucasSantana-Dev/Lucky/issues/1388)) ([d3b274a](https://github.com/LucasSantana-Dev/Lucky/commit/d3b274afa694ae8b35e3052ba8a366afee32d98f))
* **bot:** validate text-based channel before send in embed command ([#1253](https://github.com/LucasSantana-Dev/Lucky/issues/1253)) ([5add32f](https://github.com/LucasSantana-Dev/Lucky/commit/5add32f7e4d88164b89fe73e7ea8c9dcaf17f909))
* **bot:** wire role exclusion enforcement + guildmembers intent ([#1668](https://github.com/LucasSantana-Dev/Lucky/issues/1668)) ([e8145af](https://github.com/LucasSantana-Dev/Lucky/commit/e8145afe9f4765b927b077d3df471a2280087e14))
* **bot:** wire setupwebmusichandler at startup ([#1321](https://github.com/LucasSantana-Dev/Lucky/issues/1321)) ([#1351](https://github.com/LucasSantana-Dev/Lucky/issues/1351)) ([dc68e7e](https://github.com/LucasSantana-Dev/Lucky/commit/dc68e7efce26598161380c60bedb1a728a72748d))
* bound external calls — Discord-429 storm + Musical-Taste hang ([#1141](https://github.com/LucasSantana-Dev/Lucky/issues/1141)) ([739d653](https://github.com/LucasSantana-Dev/Lucky/commit/739d653271a12b5a278d141545c3b5618f39f50c))
* bound music queue params, type rolegroup mapping, harden ci lint ([#1588](https://github.com/LucasSantana-Dev/Lucky/issues/1588)) ([309d5d9](https://github.com/LucasSantana-Dev/Lucky/commit/309d5d9c9bbb04d2362fd0fe65e2db0f677169c1))
* **ci:** add bot to required containers and replace dead unhealthy grep ([#1054](https://github.com/LucasSantana-Dev/Lucky/issues/1054)) ([b16109e](https://github.com/LucasSantana-Dev/Lucky/commit/b16109ee1de691d9d1bac69ade0168a9a69b0a75))
* **ci:** add figurinhas2026 to Vercel deploy watch ([#1063](https://github.com/LucasSantana-Dev/Lucky/issues/1063)) ([b3f5e64](https://github.com/LucasSantana-Dev/Lucky/commit/b3f5e6465be5a77222ad9eccb109c2df7c169a94))
* **ci:** archive squash-merged release branch instead of failing FF ([#946](https://github.com/LucasSantana-Dev/Lucky/issues/946)) ([111e860](https://github.com/LucasSantana-Dev/Lucky/commit/111e860a9efa24590ee89e975da4ab7886aaacaf))
* **ci:** cf pages deploy uses root lockfile (stops silent failure) ([#1673](https://github.com/LucasSantana-Dev/Lucky/issues/1673)) ([8824fc3](https://github.com/LucasSantana-Dev/Lucky/commit/8824fc377e17bd4938b8af7d21050b2aa47b4982))
* **ci:** danger node 24 compatibility ([#1659](https://github.com/LucasSantana-Dev/Lucky/issues/1659)) ([862426a](https://github.com/LucasSantana-Dev/Lucky/commit/862426a32f7d786644a02c8bde5a4c5d1e6bb6e8))
* **ci:** grant review-tools caller the scopes its reusables require ([#1424](https://github.com/LucasSantana-Dev/Lucky/issues/1424)) ([c215675](https://github.com/LucasSantana-Dev/Lucky/commit/c2156759754ed65cfecb8f8fa9b25f5347522f5c))
* **ci:** hard-fail deploy on sustained 429 instead of silent oauth pass ([#1045](https://github.com/LucasSantana-Dev/Lucky/issues/1045)) ([2a6b05c](https://github.com/LucasSantana-Dev/Lucky/commit/2a6b05ccaad42dbade7b4ae374e27f8661b9ac0b))
* **ci:** lockfile-hash BuildKit npm cache key to prevent esbuild version mismatch ([#1016](https://github.com/LucasSantana-Dev/Lucky/issues/1016)) ([1b3c258](https://github.com/LucasSantana-Dev/Lucky/commit/1b3c2584baf7a9361da89bf911267ca6876ff667))
* **ci:** lockfile-hash BuildKit npm cache key to prevent esbuild version mismatch ([#1065](https://github.com/LucasSantana-Dev/Lucky/issues/1065)) ([3579966](https://github.com/LucasSantana-Dev/Lucky/commit/35799666b5acc8f90b109eef03757912d192379a))
* **ci:** lockfile-hash BuildKit npm cache key to prevent esbuild version mismatch ([#1067](https://github.com/LucasSantana-Dev/Lucky/issues/1067)) ([7c5c447](https://github.com/LucasSantana-Dev/Lucky/commit/7c5c447ebb128b2ea2cb4bc717c3a3d1d8a56c6c))
* **ci:** lockfile-hash BuildKit npm cache key to prevent esbuild version mismatch ([#1075](https://github.com/LucasSantana-Dev/Lucky/issues/1075)) ([00ee269](https://github.com/LucasSantana-Dev/Lucky/commit/00ee26962d35622af8bcaeb7a84f79bddb7ce5d8))
* **ci:** lowercase image ref in yt-dlp smoke test ([e6267f5](https://github.com/LucasSantana-Dev/Lucky/commit/e6267f516dc50c417be6cbebdfe1d9b1358368c0))
* **ci:** lowercase image ref in yt-dlp smoke test ([ccb2855](https://github.com/LucasSantana-Dev/Lucky/commit/ccb2855745d1640c5a75a2aaebdc1fd61605578a))
* **ci:** make husky optional in prepare script to unblock docker builds ([#1060](https://github.com/LucasSantana-Dev/Lucky/issues/1060)) ([9bf7c0e](https://github.com/LucasSantana-Dev/Lucky/commit/9bf7c0e91e671eb1347d37d1265d6a2beb376d68))
* **ci:** pin GitHub Actions to commit SHAs, scope secrets, harden Renovate ([#1706](https://github.com/LucasSantana-Dev/Lucky/issues/1706)) ([1239e28](https://github.com/LucasSantana-Dev/Lucky/commit/1239e286df0e222f4a0b39f328c622901a96f916))
* **ci:** post error commit status on deploy lock contention ([#1052](https://github.com/LucasSantana-Dev/Lucky/issues/1052)) ([869d6f0](https://github.com/LucasSantana-Dev/Lucky/commit/869d6f03eae0f807befa1f712ec3a4e6c422aa9d))
* **ci:** quality/Lint green again — core rules off for bot/shared at root lint ([#1364](https://github.com/LucasSantana-Dev/Lucky/issues/1364)) ([#1365](https://github.com/LucasSantana-Dev/Lucky/issues/1365)) ([cc2322f](https://github.com/LucasSantana-Dev/Lucky/commit/cc2322f0ed999ffe1aabd341b1371260ace718d5))
* **ci:** scope docker build cache per matrix service ([#1712](https://github.com/LucasSantana-Dev/Lucky/issues/1712)) ([3ed9aae](https://github.com/LucasSantana-Dev/Lucky/commit/3ed9aaec6e93ec713144427d2e8290300e214c15))
* **ci:** skip docker-build validation for non-docker-relevant PRs ([#1711](https://github.com/LucasSantana-Dev/Lucky/issues/1711)) ([5ea19ea](https://github.com/LucasSantana-Dev/Lucky/commit/5ea19eabf162c7ab82a1bd242979df8d8354156e))
* **ci:** surface async deploy failures via commit statuses ([#1046](https://github.com/LucasSantana-Dev/Lucky/issues/1046)) ([b0838ac](https://github.com/LucasSantana-Dev/Lucky/commit/b0838aca3cd3f7d69024619c4eb37eecea337b7f))
* **ci:** use v-prefixed trivy-action tag ([#934](https://github.com/LucasSantana-Dev/Lucky/issues/934)) ([ffae3cf](https://github.com/LucasSantana-Dev/Lucky/commit/ffae3cfbb0941c6ca16a8bf387511c811cd6ed82))
* **codeql:** resolve open codeql alerts ([0e0dfbe](https://github.com/LucasSantana-Dev/Lucky/commit/0e0dfbe5c027788dcc94953a67b52bbe93cc952b))
* **compose:** tag container logs so loki labels them by name ([#1476](https://github.com/LucasSantana-Dev/Lucky/issues/1476)) ([4e956df](https://github.com/LucasSantana-Dev/Lucky/commit/4e956dfaad3ab88ea4d7d1f2db5874b3535f4cdd))
* **deploy:** derive require_running_containers from docker compose ([#1601](https://github.com/LucasSantana-Dev/Lucky/issues/1601)) ([5715249](https://github.com/LucasSantana-Dev/Lucky/commit/571524924f2efe0cd7b5ab0d990631a86f220378))
* **deploy:** persist last-good across deploys (gitignore it) ([#1234](https://github.com/LucasSantana-Dev/Lucky/issues/1234)) ([44f6487](https://github.com/LucasSantana-Dev/Lucky/commit/44f6487bf6fad06c4bcab3f688feb7f974696719))
* **deploy:** pin to short image tag; never build under a pinned tag ([#1232](https://github.com/LucasSantana-Dev/Lucky/issues/1232)) ([d874d59](https://github.com/LucasSantana-Dev/Lucky/commit/d874d59bf8bb49588c08c51226975cc80b8827b3))
* **deploy:** probe nginx health on container port 8080 not 80 ([#1236](https://github.com/LucasSantana-Dev/Lucky/issues/1236)) ([918689d](https://github.com/LucasSantana-Dev/Lucky/commit/918689dc29c7bd7163caa5bec2b0336cb508fd43))
* **deploy:** read webhook hooks.json from live directory mount ([#1231](https://github.com/LucasSantana-Dev/Lucky/issues/1231)) ([e559f42](https://github.com/LucasSantana-Dev/Lucky/commit/e559f4260bf115400ecde124b6406275e42fd888))
* **deploy:** record auto-rollback last-good from image commit-sha ([#1235](https://github.com/LucasSantana-Dev/Lucky/issues/1235)) ([9cc21e7](https://github.com/LucasSantana-Dev/Lucky/commit/9cc21e76d49a8fb0f3ea74a73ce7dcf59f460861))
* **deploy:** ship prisma cli in production images + unify esbuild ([#1080](https://github.com/LucasSantana-Dev/Lucky/issues/1080)) ([8e422b3](https://github.com/LucasSantana-Dev/Lucky/commit/8e422b391dd939f12abf9dea5ab2501cd5777968))
* **deploy:** verify + cache-correct the frontend so deploys actually reach users ([#1576](https://github.com/LucasSantana-Dev/Lucky/issues/1576)) ([9178576](https://github.com/LucasSantana-Dev/Lucky/commit/9178576c2c3d9b2743b5417f2516f6d9208cacd8))
* **deploy:** wire GITHUB_DEPLOY_STATUS_TOKEN into lucky-webhook container ([#1597](https://github.com/LucasSantana-Dev/Lucky/issues/1597)) ([ad4b7ed](https://github.com/LucasSantana-Dev/Lucky/commit/ad4b7ed32a66ab945ed610333a58131379b7cc08))
* **deps:** bump multer to 2.2.0 to fix high-severity dos advisory ([#1493](https://github.com/LucasSantana-Dev/Lucky/issues/1493)) ([4d57ac8](https://github.com/LucasSantana-Dev/Lucky/commit/4d57ac87b0b016ffd8d79306c0705f1294c9a37a))
* **deps:** bump qs to 6.15.2 and hono to 4.12.25 (audit) ([#1295](https://github.com/LucasSantana-Dev/Lucky/issues/1295)) ([ae5d949](https://github.com/LucasSantana-Dev/Lucky/commit/ae5d949c2f756eb554a24621c952cd8021b7a580))
* **deps:** pin piscina 4.9.3 for high-severity rce advisory ([#1504](https://github.com/LucasSantana-Dev/Lucky/issues/1504)) ([10b68e6](https://github.com/LucasSantana-Dev/Lucky/commit/10b68e6597bae7c39286662293f1587780df0a30))
* **deps:** resolve npm audit vulnerabilities (1 critical + 5 moderate) ([#1708](https://github.com/LucasSantana-Dev/Lucky/issues/1708)) ([e2b07bf](https://github.com/LucasSantana-Dev/Lucky/commit/e2b07bfece040e3f65bf0e62ff5a7565b93b670d))
* **docker:** add C toolchain to deps-production for opus source-build fallback ([#1310](https://github.com/LucasSantana-Dev/Lucky/issues/1310)) ([5ed7f11](https://github.com/LucasSantana-Dev/Lucky/commit/5ed7f11e0747eef6f303d1aa8f3f1fe8889eb351))
* **docker:** bump npm to patch bundled undici/tar CVEs in base image ([#1709](https://github.com/LucasSantana-Dev/Lucky/issues/1709)) ([a635a0c](https://github.com/LucasSantana-Dev/Lucky/commit/a635a0c33c77ff99cd27369d3a8398ea51cc96de))
* **docker:** copy CHANGELOG.md into frontend build context ([#937](https://github.com/LucasSantana-Dev/Lucky/issues/937)) ([44f302e](https://github.com/LucasSantana-Dev/Lucky/commit/44f302e3faf8fd448558660e964ac93aaf5ef88f))
* **download:** drop invalid --extract-flat flag from yt-dlp download ([#1488](https://github.com/LucasSantana-Dev/Lucky/issues/1488)) ([9d29144](https://github.com/LucasSantana-Dev/Lucky/commit/9d291441d59ce7a01e717ad04f6844ac3d8b7947))
* **frontend:** default add-to-discord cta to public application id ([#1495](https://github.com/LucasSantana-Dev/Lucky/issues/1495)) ([efda71e](https://github.com/LucasSantana-Dev/Lucky/commit/efda71e38c7152abb0d5fca2a708cbe960720ec4))
* **frontend:** fix CF Pages API routing and remove Vercel Analytics ([#1596](https://github.com/LucasSantana-Dev/Lucky/issues/1596)) ([2902984](https://github.com/LucasSantana-Dev/Lucky/commit/2902984146f090eca210149eb84ea6e593c40747))
* **frontend:** flush moderation empty state (stray dark band) ([#1693](https://github.com/LucasSantana-Dev/Lucky/issues/1693)) ([c64041a](https://github.com/LucasSantana-Dev/Lucky/commit/c64041a9e5aa25d411ad5115cfa0038d779a693b))
* **frontend:** healthcheck uses busybox wget, not bash /dev/tcp ([#1106](https://github.com/LucasSantana-Dev/Lucky/issues/1106)) ([ec7a449](https://github.com/LucasSantana-Dev/Lucky/commit/ec7a449140eb53be135db321d0b9ca8274aafd30))
* guard unsafe external API response handling ([#1207](https://github.com/LucasSantana-Dev/Lucky/issues/1207)) ([#1217](https://github.com/LucasSantana-Dev/Lucky/issues/1217)) ([3b26b72](https://github.com/LucasSantana-Dev/Lucky/commit/3b26b7279312643523533d945ee0d2e85d7b9337))
* **help:** split large command categories across embed fields ([#1489](https://github.com/LucasSantana-Dev/Lucky/issues/1489)) ([0fa5786](https://github.com/LucasSantana-Dev/Lucky/commit/0fa578646fe0671eda85eb6b36db076c6e0fafb1))
* **infra:** route staging via host port ([#1548](https://github.com/LucasSantana-Dev/Lucky/issues/1548)) ([fe5b153](https://github.com/LucasSantana-Dev/Lucky/commit/fe5b153b2ebadbfaf20f67c95e964f3f06d443fe))
* **infra:** staging deploy git ownership ([#1554](https://github.com/LucasSantana-Dev/Lucky/issues/1554)) ([de5a322](https://github.com/LucasSantana-Dev/Lucky/commit/de5a3220dac6bd517280405c69097eaca8885380))
* **infra:** staging deploy health check ([#1556](https://github.com/LucasSantana-Dev/Lucky/issues/1556)) ([fda6eea](https://github.com/LucasSantana-Dev/Lucky/commit/fda6eea11e2da3f215538850445d4b9dcfd9e394))
* **logs:** serialize server logs with level, message and actor ([#1677](https://github.com/LucasSantana-Dev/Lucky/issues/1677)) ([acd8fe3](https://github.com/LucasSantana-Dev/Lucky/commit/acd8fe31493931cd1cba5e93ed46d93bd35fe514))
* **middleware:** resolve guildAccess non-atomic session+context staleness window ([5a64dd1](https://github.com/LucasSantana-Dev/Lucky/commit/5a64dd17bb1d9143c82eee49821c38e75a7f13ab))
* **moderation:** route context menus in the live event handler ([#1517](https://github.com/LucasSantana-Dev/Lucky/issues/1517)) ([0232237](https://github.com/LucasSantana-Dev/Lucky/commit/0232237d9912dac9281b2e53902c4487542b98ce))
* **music:** re-target music guild FKs to discordId ([#1270](https://github.com/LucasSantana-Dev/Lucky/issues/1270)) ([765d9d8](https://github.com/LucasSantana-Dev/Lucky/commit/765d9d81d2b3e776b24d70e8089056f010dd6351))
* **music:** surface youtube unavailability instead of generic errors ([#1146](https://github.com/LucasSantana-Dev/Lucky/issues/1146)) ([0e66fe2](https://github.com/LucasSantana-Dev/Lucky/commit/0e66fe2e2f7f70dcdabb81e18a25cff0bdf32a50))
* **player:** warn not error on bridge exhaustion for unplayable tracks ([#1507](https://github.com/LucasSantana-Dev/Lucky/issues/1507)) ([d7a4a58](https://github.com/LucasSantana-Dev/Lucky/commit/d7a4a5885ffa74fe5cbf22819df08a4dbc53e729))
* **play:** isolate post-play background ops ([#1085](https://github.com/LucasSantana-Dev/Lucky/issues/1085)) ([#1101](https://github.com/LucasSantana-Dev/Lucky/issues/1101)) ([ba994c4](https://github.com/LucasSantana-Dev/Lucky/commit/ba994c428253737826bbd10540112714cc0d4c6f))
* **reaction-roles:** PUT panel edit deletes mappings by cuid not snowflake ([#1675](https://github.com/LucasSantana-Dev/Lucky/issues/1675)) ([#1676](https://github.com/LucasSantana-Dev/Lucky/issues/1676)) ([a51c70f](https://github.com/LucasSantana-Dev/Lucky/commit/a51c70f77dac207c5c76c8b1155f77a033a5e04b))
* **reaction-roles:** validate roleIds, fix update rollback, serialize concurrent appends ([#1587](https://github.com/LucasSantana-Dev/Lucky/issues/1587)) ([6873ac8](https://github.com/LucasSantana-Dev/Lucky/commit/6873ac8d398aa26f50d6a204d7d1de83557a402e))
* **release:** set group-pull-request-title-pattern so releases auto-tag ([#1521](https://github.com/LucasSantana-Dev/Lucky/issues/1521)) ([b0e0f5f](https://github.com/LucasSantana-Dev/Lucky/commit/b0e0f5f40497c4be98135acb66b24a79e6763df2))
* **release:** set pull-request-title-pattern to include version ([#1514](https://github.com/LucasSantana-Dev/Lucky/issues/1514)) ([cde12ec](https://github.com/LucasSantana-Dev/Lucky/commit/cde12ecc9881b1ca496fb0112e98d3bae2910c8e))
* **release:** tag-guard reconciles autorelease label ([#1561](https://github.com/LucasSantana-Dev/Lucky/issues/1561)) ([#1583](https://github.com/LucasSantana-Dev/Lucky/issues/1583)) ([6505f44](https://github.com/LucasSantana-Dev/Lucky/commit/6505f446b55fd2eb5ca5c87c5d105f2da975e28c))
* resolve discord 429 rate-limit storm and archived thread crash ([#1078](https://github.com/LucasSantana-Dev/Lucky/issues/1078)) ([e79858e](https://github.com/LucasSantana-Dev/Lucky/commit/e79858ec7505b441bf538e7c38452476bd3f78f1))
* resolve Prettier syntax error in queueManipulation.spec.ts ([#985](https://github.com/LucasSantana-Dev/Lucky/issues/985)) ([7cf4c83](https://github.com/LucasSantana-Dev/Lucky/commit/7cf4c83ee45da7ade4559957ff7a707a3b15871a))
* **schema:** add unique guild+thread constraint to GuildForumThread ([#1607](https://github.com/LucasSantana-Dev/Lucky/issues/1607)) ([6c4c8ab](https://github.com/LucasSantana-Dev/Lucky/commit/6c4c8ab9a7488149dece8f486160ca3125d17a4e))
* **security:** bump vite 8.0.16 + form-data 4.0.6 for high advisories ([#1457](https://github.com/LucasSantana-Dev/Lucky/issues/1457)) ([58d21d5](https://github.com/LucasSantana-Dev/Lucky/commit/58d21d56ad437bb5526dd5dcc9e5af3603d4b310))
* **security:** pass staging webhook secret via env not argv ([#1600](https://github.com/LucasSantana-Dev/Lucky/issues/1600)) ([d12efc5](https://github.com/LucasSantana-Dev/Lucky/commit/d12efc519570026cf9a6f1b075d57b99d41898e2))
* **security:** redact operational diagnostics from /api/health/auth-config ([#1710](https://github.com/LucasSantana-Dev/Lucky/issues/1710)) ([e1b6b61](https://github.com/LucasSantana-Dev/Lucky/commit/e1b6b61c493eabd4d633d9600c46ad29a3ffc781))
* **security:** redact secrets/PII from logs ([#1208](https://github.com/LucasSantana-Dev/Lucky/issues/1208)) ([#1220](https://github.com/LucasSantana-Dev/Lucky/issues/1220)) ([2a09f90](https://github.com/LucasSantana-Dev/Lucky/commit/2a09f900c87e9ca1ef8c50a5ece6b1d7eecbc11e))
* **security:** resolve CodeQL/Semgrep findings (XSS, cookie, log injection, nginx headers) ([#1707](https://github.com/LucasSantana-Dev/Lucky/issues/1707)) ([3a30135](https://github.com/LucasSantana-Dev/Lucky/commit/3a301358d7cae1091bcbb79a1ff17c638317e641))
* **security:** verify bot authorship before trusting slug marker ([#1599](https://github.com/LucasSantana-Dev/Lucky/issues/1599)) ([23bf73a](https://github.com/LucasSantana-Dev/Lucky/commit/23bf73a3e7db054d63ab7faea60db66124fbbfe9))
* **shared:** drop buggy token-overlap util + optimize levenshtein ([#1246](https://github.com/LucasSantana-Dev/Lucky/issues/1246)) ([5b65d47](https://github.com/LucasSantana-Dev/Lucky/commit/5b65d4768f0e3bf19ca9e211957ce2fec07ef4f6))
* **shared:** env-isolate environment.test.ts (no secret dumps) ([#1292](https://github.com/LucasSantana-Dev/Lucky/issues/1292)) ([588037c](https://github.com/LucasSantana-Dev/Lucky/commit/588037cf8b3a7424ad922b15d28aeb8548eb082e))
* **shared:** export ./utils/monitoring subpath — fixes lucky-bot crash-loop ([#1105](https://github.com/LucasSantana-Dev/Lucky/issues/1105)) ([2c959f3](https://github.com/LucasSantana-Dev/Lucky/commit/2c959f3d9765acdedab969faaaa229869a657ded))
* **shared:** export config/* subpath for prod esm resolution ([#1250](https://github.com/LucasSantana-Dev/Lucky/issues/1250)) ([f4167a8](https://github.com/LucasSantana-Dev/Lucky/commit/f4167a80f2b78a693e9aacf5744358137e400f17))
* **shared:** export utils/support subpath for prod esm resolution ([#1248](https://github.com/LucasSantana-Dev/Lucky/issues/1248)) ([8d3c092](https://github.com/LucasSantana-Dev/Lucky/commit/8d3c09265997e360e050d9006b55e12c8320abf3))
* **shared:** guard JSON.parse on embed data in CustomCommandService ([#1168](https://github.com/LucasSantana-Dev/Lucky/issues/1168)) ([1c46b55](https://github.com/LucasSantana-Dev/Lucky/commit/1c46b557d7bcd5c847aca14c0562cae8a9bb77a0))
* **shared:** log db error in feature-toggle override read ([#1286](https://github.com/LucasSantana-Dev/Lucky/issues/1286)) ([#1411](https://github.com/LucasSantana-Dev/Lucky/issues/1411)) ([0dfc409](https://github.com/LucasSantana-Dev/Lucky/commit/0dfc4091c1e688569f656851b39f06716eecb4a0))
* **shared:** make LevelService.addXP atomic to prevent lost XP under concurrency ([#1178](https://github.com/LucasSantana-Dev/Lucky/issues/1178)) ([d1edffe](https://github.com/LucasSantana-Dev/Lucky/commit/d1edffe1c410b7393e184c796edeec83e4a17cae))
* **shared:** make read-then-write service paths atomic ([#1199](https://github.com/LucasSantana-Dev/Lucky/issues/1199)) ([#1340](https://github.com/LucasSantana-Dev/Lucky/issues/1340)) ([ba1b840](https://github.com/LucasSantana-Dev/Lucky/commit/ba1b840accb4858837c0b46e8018b4d1bcd53291))
* **shared:** normalize embed template name on gettemplate ([#1327](https://github.com/LucasSantana-Dev/Lucky/issues/1327)) ([#1350](https://github.com/LucasSantana-Dev/Lucky/issues/1350)) ([d221b57](https://github.com/LucasSantana-Dev/Lucky/commit/d221b577db03473f0930747362c65861aae501fa))
* **shared:** safe env parsing via parseIntEnv helper ([#1209](https://github.com/LucasSantana-Dev/Lucky/issues/1209)) ([#1335](https://github.com/LucasSantana-Dev/Lucky/issues/1335)) ([32e3684](https://github.com/LucasSantana-Dev/Lucky/commit/32e36849ac0b8c9b3e839fc24a97f1f6c1972376))
* **shared:** surface Redis client init errors instead of silent swallow ([#1176](https://github.com/LucasSantana-Dev/Lucky/issues/1176)) ([157c14e](https://github.com/LucasSantana-Dev/Lucky/commit/157c14ec558a5fffd54e34400eb6a0b02a5a2763))
* **shared:** validate EmbedData shape with Zod before storing custom commands ([#1179](https://github.com/LucasSantana-Dev/Lucky/issues/1179)) ([7419b0e](https://github.com/LucasSantana-Dev/Lucky/commit/7419b0e1f4a4547b8a019c184fe63a41c2dcb017))
* **shared:** validate guildautomation json on read ([#1194](https://github.com/LucasSantana-Dev/Lucky/issues/1194)) ([#1346](https://github.com/LucasSantana-Dev/Lucky/issues/1346)) ([93d9eea](https://github.com/LucasSantana-Dev/Lucky/commit/93d9eea104c989485b125eb2de494a8032c2f6b4))
* **shared:** wrap ModerationService.createCase in transaction to prevent duplicate case numbers ([#1167](https://github.com/LucasSantana-Dev/Lucky/issues/1167)) ([be52580](https://github.com/LucasSantana-Dev/Lucky/commit/be5258049b6826c4a7141d4b00a8b6f6777d332e))
* **sonar:** clear main reliability gate - s1244 and tailwind v4 fps ([#1671](https://github.com/LucasSantana-Dev/Lucky/issues/1671)) ([c12059d](https://github.com/LucasSantana-Dev/Lucky/commit/c12059dfc059db1915706723659812b088c5f34c))
* **spotify:** log oauth token-exchange failures ([#1286](https://github.com/LucasSantana-Dev/Lucky/issues/1286) track b) ([8306c35](https://github.com/LucasSantana-Dev/Lucky/commit/8306c35b19587d5b59e8092c0e245a2ed087b658))
* **telemetry:** un-silence skip-reason emoji prefill errors ([#1660](https://github.com/LucasSantana-Dev/Lucky/issues/1660)) ([5eabbd2](https://github.com/LucasSantana-Dev/Lucky/commit/5eabbd2bad04ee92885766ba7184219ea17e5758))
* **test:** close open handles causing jest force-exit in bot suite ([#1605](https://github.com/LucasSantana-Dev/Lucky/issues/1605)) ([cf2a026](https://github.com/LucasSantana-Dev/Lucky/commit/cf2a026d4852e2889eb18e1a0ce2389d73da3333))
* **twitch:** add debug logging for skipped channel notifications ([#947](https://github.com/LucasSantana-Dev/Lucky/issues/947)) ([0dcf1c2](https://github.com/LucasSantana-Dev/Lucky/commit/0dcf1c2e5c32cda64f80e21f20a9e888715f6ca8))
* **twitch:** re-subscribe to EventSub after unexpected reconnect ([#870](https://github.com/LucasSantana-Dev/Lucky/issues/870)) ([#1395](https://github.com/LucasSantana-Dev/Lucky/issues/1395)) ([78a30f3](https://github.com/LucasSantana-Dev/Lucky/commit/78a30f31b9e97bd9e5fe86397ce5bdca272c0c10))
* **twitch:** refresh bot subscriptions on web add/remove ([#870](https://github.com/LucasSantana-Dev/Lucky/issues/870)) ([939d4b3](https://github.com/LucasSantana-Dev/Lucky/commit/939d4b3721158d0c52c2f9c7944709baf38d35c0))
* **ui:** address CodeRabbit findings on [#856](https://github.com/LucasSantana-Dev/Lucky/issues/856) ([56f2c82](https://github.com/LucasSantana-Dev/Lucky/commit/56f2c823eeec6bf2d468595fec509284b31e82da))
* **web:** clear auth check promise on settle, not via 100ms timer ([#1311](https://github.com/LucasSantana-Dev/Lucky/issues/1311)) ([5cc8eef](https://github.com/LucasSantana-Dev/Lucky/commit/5cc8eefd7d83a5319175b056616ffe097a031299))
* **web:** GuildAutomation error state when both fetches reject ([#1144](https://github.com/LucasSantana-Dev/Lucky/issues/1144)) ([f789aa3](https://github.com/LucasSantana-Dev/Lucky/commit/f789aa3e0e110958a0d56230c8273caaca4e6a85))
* **web:** language dropdown switches app language via radio group ([d4fdd98](https://github.com/LucasSantana-Dev/Lucky/commit/d4fdd9880f1246eb985b1214899302eb7b115192))
* **web:** relabel landing RepoCard stats to real servers/users ([#1145](https://github.com/LucasSantana-Dev/Lucky/issues/1145)) ([2d63983](https://github.com/LucasSantana-Dev/Lucky/commit/2d6398374f9f0081575992d978c7f57f22005858))
* **web:** remove dead featuresStore toggle code + rollback on failure ([#1147](https://github.com/LucasSantana-Dev/Lucky/issues/1147)) ([f8697fb](https://github.com/LucasSantana-Dev/Lucky/commit/f8697fb36532a76f5106dd0fb1bc9d13e5351c71))
* **web:** report swallowed member-context fetch error to Sentry ([#1286](https://github.com/LucasSantana-Dev/Lucky/issues/1286) B3) ([#1416](https://github.com/LucasSantana-Dev/Lucky/issues/1416)) ([85f141d](https://github.com/LucasSantana-Dev/Lucky/commit/85f141d7926ef9eeec4a1195dda9702df25d7c02))
* **web:** route handled errors to Sentry, enforce no-console ([#1296](https://github.com/LucasSantana-Dev/Lucky/issues/1296)) ([a34e777](https://github.com/LucasSantana-Dev/Lucky/commit/a34e777d1627ad3a2715b49f211c4b7bd3e74266))
* **web:** surface swallowed fetch errors instead of silent catch ([#1254](https://github.com/LucasSantana-Dev/Lucky/issues/1254)) ([6afb0cd](https://github.com/LucasSantana-Dev/Lucky/commit/6afb0cd4f1a81f5c5e1616c7925c7bc75b9524b6))


### Performance Improvements

* **bot:** bound autoplay Maps + parallelize replenisher awaits ([#1215](https://github.com/LucasSantana-Dev/Lucky/issues/1215)) ([1e55afa](https://github.com/LucasSantana-Dev/Lucky/commit/1e55afa125acbb60f0b1d28ff9c168a5e32b8ead))
* **bot:** bound external scrobbler track cache with lru+ttl ([#1282](https://github.com/LucasSantana-Dev/Lucky/issues/1282)) ([#1316](https://github.com/LucasSantana-Dev/Lucky/issues/1316)) ([7f29efc](https://github.com/LucasSantana-Dev/Lucky/commit/7f29efce0ea9ad0b6ad1dff6edfae57d4f15b2f8))
* bound unbounded findMany queries ([#1206](https://github.com/LucasSantana-Dev/Lucky/issues/1206)) ([#1214](https://github.com/LucasSantana-Dev/Lucky/issues/1214)) ([cdc0082](https://github.com/LucasSantana-Dev/Lucky/commit/cdc0082b64f407c313850e00864055b669bec3d8))
* **shared:** batch recommendation telemetry counts in one groupBy ([#1308](https://github.com/LucasSantana-Dev/Lucky/issues/1308)) ([e5a5973](https://github.com/LucasSantana-Dev/Lucky/commit/e5a5973d9c25d5926ab576b13265fe05c2d87032))

## [2.32.3](https://github.com/LucasSantana-Dev/Lucky/compare/v2.32.2...v2.32.3) (2026-07-09)


### Bug Fixes

* **backend:** guard timingsafeequal against length mismatch in lastfm route ([#1719](https://github.com/LucasSantana-Dev/Lucky/issues/1719)) ([6d58671](https://github.com/LucasSantana-Dev/Lucky/commit/6d586711c804be9f66199338330ca0746c4e8fe5))
* **security:** resolve CodeQL/Semgrep findings (XSS, cookie, log injection, nginx headers) ([#1707](https://github.com/LucasSantana-Dev/Lucky/issues/1707)) ([3a30135](https://github.com/LucasSantana-Dev/Lucky/commit/3a301358d7cae1091bcbb79a1ff17c638317e641))

## [2.32.2](https://github.com/LucasSantana-Dev/Lucky/compare/v2.32.1...v2.32.2) (2026-07-09)


### Bug Fixes

* **ci:** scope docker build cache per matrix service ([#1712](https://github.com/LucasSantana-Dev/Lucky/issues/1712)) ([3ed9aae](https://github.com/LucasSantana-Dev/Lucky/commit/3ed9aaec6e93ec713144427d2e8290300e214c15))
* **security:** redact operational diagnostics from /api/health/auth-config ([#1710](https://github.com/LucasSantana-Dev/Lucky/issues/1710)) ([e1b6b61](https://github.com/LucasSantana-Dev/Lucky/commit/e1b6b61c493eabd4d633d9600c46ad29a3ffc781))

## [2.32.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.32.0...v2.32.1) (2026-07-09)


### Bug Fixes

* **bot:** collect /vaga descricao via modal, not a single-line option ([#1701](https://github.com/LucasSantana-Dev/Lucky/issues/1701)) ([ba20cd8](https://github.com/LucasSantana-Dev/Lucky/commit/ba20cd8f0857983e0f0765e16cf91722ba568e6c))
* **ci:** pin GitHub Actions to commit SHAs, scope secrets, harden Renovate ([#1706](https://github.com/LucasSantana-Dev/Lucky/issues/1706)) ([1239e28](https://github.com/LucasSantana-Dev/Lucky/commit/1239e286df0e222f4a0b39f328c622901a96f916))
* **ci:** skip docker-build validation for non-docker-relevant PRs ([#1711](https://github.com/LucasSantana-Dev/Lucky/issues/1711)) ([5ea19ea](https://github.com/LucasSantana-Dev/Lucky/commit/5ea19eabf162c7ab82a1bd242979df8d8354156e))
* **deps:** resolve npm audit vulnerabilities (1 critical + 5 moderate) ([#1708](https://github.com/LucasSantana-Dev/Lucky/issues/1708)) ([e2b07bf](https://github.com/LucasSantana-Dev/Lucky/commit/e2b07bfece040e3f65bf0e62ff5a7565b93b670d))
* **docker:** bump npm to patch bundled undici/tar CVEs in base image ([#1709](https://github.com/LucasSantana-Dev/Lucky/issues/1709)) ([a635a0c](https://github.com/LucasSantana-Dev/Lucky/commit/a635a0c33c77ff99cd27369d3a8398ea51cc96de))

## [2.32.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.31.0...v2.32.0) (2026-07-03)


### Features

* **backend:** read-only guild members/roles service endpoints ([#1691](https://github.com/LucasSantana-Dev/Lucky/issues/1691)) ([fd04b6e](https://github.com/LucasSantana-Dev/Lucky/commit/fd04b6ef5f8a1609a468bb97f43213df488af8a8))
* service announce endpoint with timing-safe key + channel allowlist ([#1681](https://github.com/LucasSantana-Dev/Lucky/issues/1681)) ([3fbf022](https://github.com/LucasSantana-Dev/Lucky/commit/3fbf02256d8aed9fb4df067dcba7d87389317acb))

## [2.31.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.30.0...v2.31.0) (2026-07-03)


### Features

* **bot:** afk status with mention replies ([#1689](https://github.com/LucasSantana-Dev/Lucky/issues/1689)) ([d8b5ba1](https://github.com/LucasSantana-Dev/Lucky/commit/d8b5ba101ea69033f18d9236481c9f8225867f08))
* **bot:** extend mod-log posting, fix twitch startup silence ([#1698](https://github.com/LucasSantana-Dev/Lucky/issues/1698)) ([fb48065](https://github.com/LucasSantana-Dev/Lucky/commit/fb4806554220e604094aee1e27a498376ad566ff))
* **bot:** persistent giveaways with reaction entry ([#1690](https://github.com/LucasSantana-Dev/Lucky/issues/1690)) ([b715af9](https://github.com/LucasSantana-Dev/Lucky/commit/b715af9df16ad016eaa7feda5f6e287d2b441933))
* **bot:** post moderation case embeds to the mod-log channel ([#1696](https://github.com/LucasSantana-Dev/Lucky/issues/1696)) ([884da0f](https://github.com/LucasSantana-Dev/Lucky/commit/884da0fc5d8d689751c02ab4546911d11dc11fb8))
* **bot:** reminders with /remind and delivery scheduler ([#1686](https://github.com/LucasSantana-Dev/Lucky/issues/1686)) ([1228290](https://github.com/LucasSantana-Dev/Lucky/commit/12282903a07538c75869c5eabb24f2823fb7411d))
* **bot:** starboard seeding and one-time first-star dm ([#1685](https://github.com/LucasSantana-Dev/Lucky/issues/1685)) ([e12e2e4](https://github.com/LucasSantana-Dev/Lucky/commit/e12e2e4e18a1d5fc256c1c83b818384c8366fe60))
* **staging:** opt-in test bot for pre-merge live smoke ([#1692](https://github.com/LucasSantana-Dev/Lucky/issues/1692)) ([c54eaba](https://github.com/LucasSantana-Dev/Lucky/commit/c54eabab1525d04297b6241eba7ea979826159b1))


### Bug Fixes

* **frontend:** flush moderation empty state (stray dark band) ([#1693](https://github.com/LucasSantana-Dev/Lucky/issues/1693)) ([c64041a](https://github.com/LucasSantana-Dev/Lucky/commit/c64041a9e5aa25d411ad5115cfa0038d779a693b))

## [2.30.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.29.0...v2.30.0) (2026-07-03)


### Features

* **bot:** /vaga command builds job posts with auto-tagged roles ([#1682](https://github.com/LucasSantana-Dev/Lucky/issues/1682)) ([963e457](https://github.com/LucasSantana-Dev/Lucky/commit/963e457af6402437b10138124052df524af37a99))
* **bot:** smart custom commands via generic command-kind seam (ADR 2026-07-03) ([#1684](https://github.com/LucasSantana-Dev/Lucky/issues/1684)) ([f0c446c](https://github.com/LucasSantana-Dev/Lucky/commit/f0c446c5dad1ab343b9a8df57f7b89ea3eaccaa2))

## [2.29.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.28.1...v2.29.0) (2026-07-02)


### Features

* **dashboard:** add role groups management page ([#1678](https://github.com/LucasSantana-Dev/Lucky/issues/1678)) ([bb8bc2c](https://github.com/LucasSantana-Dev/Lucky/commit/bb8bc2c9d2e2a0dd2cccd3ff690c16531a576016))


### Bug Fixes

* **ci:** cf pages deploy uses root lockfile (stops silent failure) ([#1673](https://github.com/LucasSantana-Dev/Lucky/issues/1673)) ([8824fc3](https://github.com/LucasSantana-Dev/Lucky/commit/8824fc377e17bd4938b8af7d21050b2aa47b4982))
* **logs:** serialize server logs with level, message and actor ([#1677](https://github.com/LucasSantana-Dev/Lucky/issues/1677)) ([acd8fe3](https://github.com/LucasSantana-Dev/Lucky/commit/acd8fe31493931cd1cba5e93ed46d93bd35fe514))
* **reaction-roles:** PUT panel edit deletes mappings by cuid not snowflake ([#1675](https://github.com/LucasSantana-Dev/Lucky/issues/1675)) ([#1676](https://github.com/LucasSantana-Dev/Lucky/issues/1676)) ([a51c70f](https://github.com/LucasSantana-Dev/Lucky/commit/a51c70f77dac207c5c76c8b1155f77a033a5e04b))

## [2.28.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.28.0...v2.28.1) (2026-07-02)


### Bug Fixes

* **batch:** bullmq worker requires maxretriesperrequest null redis ([#1665](https://github.com/LucasSantana-Dev/Lucky/issues/1665)) ([f5adffe](https://github.com/LucasSantana-Dev/Lucky/commit/f5adffe8f17df02362ac34d619ad35836706e614))
* **bot:** wire role exclusion enforcement + guildmembers intent ([#1668](https://github.com/LucasSantana-Dev/Lucky/issues/1668)) ([e8145af](https://github.com/LucasSantana-Dev/Lucky/commit/e8145afe9f4765b927b077d3df471a2280087e14))
* **sonar:** clear main reliability gate - s1244 and tailwind v4 fps ([#1671](https://github.com/LucasSantana-Dev/Lucky/issues/1671)) ([c12059d](https://github.com/LucasSantana-Dev/Lucky/commit/c12059dfc059db1915706723659812b088c5f34c))
* **telemetry:** un-silence skip-reason emoji prefill errors ([#1660](https://github.com/LucasSantana-Dev/Lucky/issues/1660)) ([5eabbd2](https://github.com/LucasSantana-Dev/Lucky/commit/5eabbd2bad04ee92885766ba7184219ea17e5758))

## [2.28.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.27.0...v2.28.0) (2026-07-02)


### Features

* guild integrations pack ([#1669](https://github.com/LucasSantana-Dev/Lucky/issues/1669)) ([64a41a4](https://github.com/LucasSantana-Dev/Lucky/commit/64a41a48a1147b06ca18e36cbd5f9a4551321d23))


### Bug Fixes

* **ci:** danger node 24 compatibility ([#1659](https://github.com/LucasSantana-Dev/Lucky/issues/1659)) ([862426a](https://github.com/LucasSantana-Dev/Lucky/commit/862426a32f7d786644a02c8bde5a4c5d1e6bb6e8))

## [2.27.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.26.0...v2.27.0) (2026-07-02)


### Features

* **bot:** add weekly community digest service ([#1609](https://github.com/LucasSantana-Dev/Lucky/issues/1609)) ([2a653bf](https://github.com/LucasSantana-Dev/Lucky/commit/2a653bff32f3e5afa15cb73aae4d41e0476da859))


### Bug Fixes

* **bot:** dead-man heartbeat + exit on fatal init failure ([#1656](https://github.com/LucasSantana-Dev/Lucky/issues/1656)) ([e379f5f](https://github.com/LucasSantana-Dev/Lucky/commit/e379f5f8bd62cfa6173cd514f1c83b5ef2080c65))

## [2.26.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.25.0...v2.26.0) (2026-07-01)


### Features

* **batch:** batch-operation framework + bulk-move-messages flagship ([#1564](https://github.com/LucasSantana-Dev/Lucky/issues/1564)) ([9d11bf5](https://github.com/LucasSantana-Dev/Lucky/commit/9d11bf5d985dc9765b75eecb0bc798e2fe0c6443))
* **bot:** add RSS bridge service for Criativaria guides ([#1608](https://github.com/LucasSantana-Dev/Lucky/issues/1608)) ([2807cad](https://github.com/LucasSantana-Dev/Lucky/commit/2807cada542424d3e4b15eaf76ec56d6b7250c8a))
* **bot:** criativaria live twitch notification (poll every 2 min) ([#1613](https://github.com/LucasSantana-Dev/Lucky/issues/1613)) ([e1d10b6](https://github.com/LucasSantana-Dev/Lucky/commit/e1d10b6efa7dd570867f4e678e9d0f6e30368bf7))


### Bug Fixes

* add missing fetch timeouts to GuildService Discord API calls ([#1641](https://github.com/LucasSantana-Dev/Lucky/issues/1641)) ([a8a57d5](https://github.com/LucasSantana-Dev/Lucky/commit/a8a57d5b780e900e0fa856804910ef8e3ed67d7a))
* auth loop between web dashboard and api subdomains ([572e320](https://github.com/LucasSantana-Dev/Lucky/commit/572e320ef803d195a96eb0f66ec42445f73a1931))
* **autoplay:** prevent over-queueing; ensure evicted recs get terminal events ([#1589](https://github.com/LucasSantana-Dev/Lucky/issues/1589)) ([815d763](https://github.com/LucasSantana-Dev/Lucky/commit/815d763329d60580f8034232b606d7d0b2814684))
* **backend:** add validateparams to forums route guildid and slug ([#1602](https://github.com/LucasSantana-Dev/Lucky/issues/1602)) ([a7102f4](https://github.com/LucasSantana-Dev/Lucky/commit/a7102f4c5f54405af37d631bfd45506b8cef4615))
* **backend:** propagate db errors from deleteReactionRoleMessage ([#1604](https://github.com/LucasSantana-Dev/Lucky/issues/1604)) ([b36fad0](https://github.com/LucasSantana-Dev/Lucky/commit/b36fad097822dd8013b02e5fd21d2cb536bab317))
* **bot:** process threadcreate regardless of newlycreated flag ([#1606](https://github.com/LucasSantana-Dev/Lucky/issues/1606)) ([be08786](https://github.com/LucasSantana-Dev/Lucky/commit/be08786eeac2b1213a58f1487d7d5b5eba53686a))
* bound music queue params, type rolegroup mapping, harden ci lint ([#1588](https://github.com/LucasSantana-Dev/Lucky/issues/1588)) ([309d5d9](https://github.com/LucasSantana-Dev/Lucky/commit/309d5d9c9bbb04d2362fd0fe65e2db0f677169c1))
* **deploy:** derive require_running_containers from docker compose ([#1601](https://github.com/LucasSantana-Dev/Lucky/issues/1601)) ([5715249](https://github.com/LucasSantana-Dev/Lucky/commit/571524924f2efe0cd7b5ab0d990631a86f220378))
* **deploy:** wire GITHUB_DEPLOY_STATUS_TOKEN into lucky-webhook container ([#1597](https://github.com/LucasSantana-Dev/Lucky/issues/1597)) ([ad4b7ed](https://github.com/LucasSantana-Dev/Lucky/commit/ad4b7ed32a66ab945ed610333a58131379b7cc08))
* **frontend:** fix CF Pages API routing and remove Vercel Analytics ([#1596](https://github.com/LucasSantana-Dev/Lucky/issues/1596)) ([2902984](https://github.com/LucasSantana-Dev/Lucky/commit/2902984146f090eca210149eb84ea6e593c40747))
* **middleware:** resolve guildAccess non-atomic session+context staleness window ([5a64dd1](https://github.com/LucasSantana-Dev/Lucky/commit/5a64dd17bb1d9143c82eee49821c38e75a7f13ab))
* **reaction-roles:** validate roleIds, fix update rollback, serialize concurrent appends ([#1587](https://github.com/LucasSantana-Dev/Lucky/issues/1587)) ([6873ac8](https://github.com/LucasSantana-Dev/Lucky/commit/6873ac8d398aa26f50d6a204d7d1de83557a402e))
* **release:** tag-guard reconciles autorelease label ([#1561](https://github.com/LucasSantana-Dev/Lucky/issues/1561)) ([#1583](https://github.com/LucasSantana-Dev/Lucky/issues/1583)) ([6505f44](https://github.com/LucasSantana-Dev/Lucky/commit/6505f446b55fd2eb5ca5c87c5d105f2da975e28c))
* **schema:** add unique guild+thread constraint to GuildForumThread ([#1607](https://github.com/LucasSantana-Dev/Lucky/issues/1607)) ([6c4c8ab](https://github.com/LucasSantana-Dev/Lucky/commit/6c4c8ab9a7488149dece8f486160ca3125d17a4e))
* **security:** pass staging webhook secret via env not argv ([#1600](https://github.com/LucasSantana-Dev/Lucky/issues/1600)) ([d12efc5](https://github.com/LucasSantana-Dev/Lucky/commit/d12efc519570026cf9a6f1b075d57b99d41898e2))
* **security:** verify bot authorship before trusting slug marker ([#1599](https://github.com/LucasSantana-Dev/Lucky/issues/1599)) ([23bf73a](https://github.com/LucasSantana-Dev/Lucky/commit/23bf73a3e7db054d63ab7faea60db66124fbbfe9))
* **test:** close open handles causing jest force-exit in bot suite ([#1605](https://github.com/LucasSantana-Dev/Lucky/issues/1605)) ([cf2a026](https://github.com/LucasSantana-Dev/Lucky/commit/cf2a026d4852e2889eb18e1a0ce2389d73da3333))

## [2.25.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.24.0...v2.25.0) (2026-06-24)


### Features

* **autoplay:** guild-scope implicit dislike for autoplay skips ([#1578](https://github.com/LucasSantana-Dev/Lucky/issues/1578)) ([70b8596](https://github.com/LucasSantana-Dev/Lucky/commit/70b8596e7d4a0de5468e701f111c288aef9abe35))

## [2.24.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.23.0...v2.24.0) (2026-06-24)


### Features

* **autoplay:** hit@k eval harness for recommendation scoring ([#1577](https://github.com/LucasSantana-Dev/Lucky/issues/1577)) ([2a0c6c4](https://github.com/LucasSantana-Dev/Lucky/commit/2a0c6c43f83fc5bf2f552549f3dfc832aeb8a95f))


### Bug Fixes

* **deploy:** verify + cache-correct the frontend so deploys actually reach users ([#1576](https://github.com/LucasSantana-Dev/Lucky/issues/1576)) ([9178576](https://github.com/LucasSantana-Dev/Lucky/commit/9178576c2c3d9b2743b5417f2516f6d9208cacd8))

## [2.23.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.22.0...v2.23.0) (2026-06-24)


### Features

* **role-groups:** composite add-styled-role v1 ([#1557](https://github.com/LucasSantana-Dev/Lucky/issues/1557)) ([c869811](https://github.com/LucasSantana-Dev/Lucky/commit/c8698117666b066f4f7aa5ad5bc38602321e6cd7))

## [2.22.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.21.0...v2.22.0) (2026-06-23)


### Features

* **dashboard:** refresh, single server switcher, i18n, avatar+cursor ([#1546](https://github.com/LucasSantana-Dev/Lucky/issues/1546)) ([abda321](https://github.com/LucasSantana-Dev/Lucky/commit/abda3219eb4e5fdbb376b619cf3ab99f390fdefc))
* **infra:** homelab staging environment for visual PR review ([#1547](https://github.com/LucasSantana-Dev/Lucky/issues/1547)) ([c15fa38](https://github.com/LucasSantana-Dev/Lucky/commit/c15fa388a61db9d1c3cfe880885f32d6020a629d))
* **reaction-roles:** editable form, emoji picker, formatting, media, export/import ([#1544](https://github.com/LucasSantana-Dev/Lucky/issues/1544)) ([ac5e0e9](https://github.com/LucasSantana-Dev/Lucky/commit/ac5e0e988a27468eb75ace887795ed80c2d75b5f))


### Bug Fixes

* **backend:** harden role + reaction-role write-path error handling ([#1543](https://github.com/LucasSantana-Dev/Lucky/issues/1543)) ([18a36ba](https://github.com/LucasSantana-Dev/Lucky/commit/18a36ba673ffaa6e5a0f1d35f28bcd62a1c9c64c))
* **infra:** route staging via host port ([#1548](https://github.com/LucasSantana-Dev/Lucky/issues/1548)) ([fe5b153](https://github.com/LucasSantana-Dev/Lucky/commit/fe5b153b2ebadbfaf20f67c95e964f3f06d443fe))
* **infra:** staging deploy git ownership ([#1554](https://github.com/LucasSantana-Dev/Lucky/issues/1554)) ([de5a322](https://github.com/LucasSantana-Dev/Lucky/commit/de5a3220dac6bd517280405c69097eaca8885380))
* **infra:** staging deploy health check ([#1556](https://github.com/LucasSantana-Dev/Lucky/issues/1556)) ([fda6eea](https://github.com/LucasSantana-Dev/Lucky/commit/fda6eea11e2da3f215538850445d4b9dcfd9e394))

## [2.21.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.20.1...v2.21.0) (2026-06-23)


### Features

* **dashboard:** reaction roles create and delete ([c5c351c](https://github.com/LucasSantana-Dev/Lucky/commit/c5c351cddeb494cbcebce5448f96538bd8f97954))
* **settings:** add Discord role management page (CRUD + bulk-delete) ([#1524](https://github.com/LucasSantana-Dev/Lucky/issues/1524)) ([7db3ca2](https://github.com/LucasSantana-Dev/Lucky/commit/7db3ca240dba8906cb2247266c806c1a178c58fe))
* **twitch:** add stream.offline, channel.update and channel.raid EventSub events ([#1531](https://github.com/LucasSantana-Dev/Lucky/issues/1531)) ([b05a9cf](https://github.com/LucasSantana-Dev/Lucky/commit/b05a9cfeab0fb6e389a70171e5e2264ae8a7577f))

## [2.20.1](https://github.com/LucasSantana-Dev/Lucky/compare/v2.20.0...v2.20.1) (2026-06-22)


### Bug Fixes

* **moderation:** route context menus in the live event handler ([#1517](https://github.com/LucasSantana-Dev/Lucky/issues/1517)) ([0232237](https://github.com/LucasSantana-Dev/Lucky/commit/0232237d9912dac9281b2e53902c4487542b98ce))
* **release:** set group-pull-request-title-pattern so releases auto-tag ([#1521](https://github.com/LucasSantana-Dev/Lucky/issues/1521)) ([b0e0f5f](https://github.com/LucasSantana-Dev/Lucky/commit/b0e0f5f40497c4be98135acb66b24a79e6763df2))

## [2.20.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.19.0...v2.20.0) (2026-06-22)


### Features

* **moderation:** move a message to another channel via right-click ([#1516](https://github.com/LucasSantana-Dev/Lucky/issues/1516)) ([9822893](https://github.com/LucasSantana-Dev/Lucky/commit/98228930177479a078016c1c20e1ba43d393b7fd))


### Bug Fixes

* **release:** set pull-request-title-pattern to include version ([#1514](https://github.com/LucasSantana-Dev/Lucky/issues/1514)) ([cde12ec](https://github.com/LucasSantana-Dev/Lucky/commit/cde12ecc9881b1ca496fb0112e98d3bae2910c8e))

## [2.19.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.18.0...v2.19.0) (2026-06-20)


### Features

* **logs:** async context propagation, discord alerts, noise filtering ([#1510](https://github.com/LucasSantana-Dev/Lucky/issues/1510)) ([a952c54](https://github.com/LucasSantana-Dev/Lucky/commit/a952c5400518f29c650abb286fada80caf34f2cd))
* **twitch:** follower and subscriber role sync ([#1509](https://github.com/LucasSantana-Dev/Lucky/issues/1509)) ([d353bc0](https://github.com/LucasSantana-Dev/Lucky/commit/d353bc068614da2310bf50393a3b321842bb8044))


### Bug Fixes

* **automod:** remove dead warn/mute/kick/ban switch cases ([#1511](https://github.com/LucasSantana-Dev/Lucky/issues/1511)) ([8ec8ed7](https://github.com/LucasSantana-Dev/Lucky/commit/8ec8ed76cbba1e30442fe17c9f15aa9ccf494dff))

## [2.18.0](https://github.com/LucasSantana-Dev/Lucky/compare/v2.17.0...v2.18.0) (2026-06-19)


### Features

* **autoplay:** add implicit-dislike-penalty signal ([#1374](https://github.com/LucasSantana-Dev/Lucky/issues/1374)) ([593c0ad](https://github.com/LucasSantana-Dev/Lucky/commit/593c0ada5b732b4a48d63204c8e849c4b5057677))
* **autoplay:** add recency-decay signal for queue diversity ([#1376](https://github.com/LucasSantana-Dev/Lucky/issues/1376)) ([b85e2a0](https://github.com/LucasSantana-Dev/Lucky/commit/b85e2a0f5d79efd04590d17db58faee5f5a50d38))
* **autoplay:** boost candidates for frequently replayed tracks ([#1370](https://github.com/LucasSantana-Dev/Lucky/issues/1370)) ([215edea](https://github.com/LucasSantana-Dev/Lucky/commit/215edea22b8e99ab114f3450323a5f5de61ce6fb))
* **autoplay:** guild opt-out toggle for sertanejo veto ([#1087](https://github.com/LucasSantana-Dev/Lucky/issues/1087)) ([#1373](https://github.com/LucasSantana-Dev/Lucky/issues/1373)) ([6cb5588](https://github.com/LucasSantana-Dev/Lucky/commit/6cb55883f850aca68f4a6d5c2d5a3e5b492df8d5))
* **autoplay:** instrument outcome eval to disambiguate [#1275](https://github.com/LucasSantana-Dev/Lucky/issues/1275) ([#1491](https://github.com/LucasSantana-Dev/Lucky/issues/1491)) ([1921ab5](https://github.com/LucasSantana-Dev/Lucky/commit/1921ab58ac8de1826fe73a931a02a9a5bf9c7541))
* **backend:** add zod validation to artists and toggles routes ([#1189](https://github.com/LucasSantana-Dev/Lucky/issues/1189)) ([#1334](https://github.com/LucasSantana-Dev/Lucky/issues/1334)) ([b59fb35](https://github.com/LucasSantana-Dev/Lucky/commit/b59fb35244d9f1712d0730035c154ba471e34544))
* **backend:** dedup key for support-report intake ([#1319](https://github.com/LucasSantana-Dev/Lucky/issues/1319)) ([#1328](https://github.com/LucasSantana-Dev/Lucky/issues/1328)) ([4d95307](https://github.com/LucasSantana-Dev/Lucky/commit/4d9530762e37c97440e2e6a6957886ff41fcc1b6))
* **backend:** move session store from Redis to Postgres ([#1111](https://github.com/LucasSantana-Dev/Lucky/issues/1111)) ([#1396](https://github.com/LucasSantana-Dev/Lucky/issues/1396)) ([ff5e0b6](https://github.com/LucasSantana-Dev/Lucky/commit/ff5e0b684aa369a208a3e01d9c9a8c4cc53e4308))
* **backend:** request-id correlation middleware for [#1286](https://github.com/LucasSantana-Dev/Lucky/issues/1286) ([#1417](https://github.com/LucasSantana-Dev/Lucky/issues/1417)) ([671ed4c](https://github.com/LucasSantana-Dev/Lucky/commit/671ed4c90471670f68346b493eade85d55a92ee9))
* **bot:** instrument serversetup criativaria invocations ([#1288](https://github.com/LucasSantana-Dev/Lucky/issues/1288)) ([#1390](https://github.com/LucasSantana-Dev/Lucky/issues/1390)) ([c37f021](https://github.com/LucasSantana-Dev/Lucky/commit/c37f021f3c28a13a6a58ed2529dcc5e3269892b1))
* **bot:** utility join-onboarding message + in-bot growth adr ([#1506](https://github.com/LucasSantana-Dev/Lucky/issues/1506)) ([0a23775](https://github.com/LucasSantana-Dev/Lucky/commit/0a23775cdb458479e0e1b23ad1e42679d6036d57))
* **db:** add check constraints on guild_settings bounds ([#1124](https://github.com/LucasSantana-Dev/Lucky/issues/1124)) ([#1338](https://github.com/LucasSantana-Dev/Lucky/issues/1338)) ([a7c7400](https://github.com/LucasSantana-Dev/Lucky/commit/a7c74007bbb0df43e45e88de52971e3858ee729a))
* growth surfaces — /invite, landing SEO + CTA, guild telemetry ([#1494](https://github.com/LucasSantana-Dev/Lucky/issues/1494)) ([205876d](https://github.com/LucasSantana-Dev/Lucky/commit/205876d4ad9ba415840abc4207ca9ac98a99e7f4))
* **music:** add previous-track command end to end ([#1239](https://github.com/LucasSantana-Dev/Lucky/issues/1239)) ([#1347](https://github.com/LucasSantana-Dev/Lucky/issues/1347)) ([7771167](https://github.com/LucasSantana-Dev/Lucky/commit/7771167e7cc1534c561d6bad3cfbd2bcf85e261f))
* **observability:** alert on redis control publish failures ([#1401](https://github.com/LucasSantana-Dev/Lucky/issues/1401)) ([6e46cd7](https://github.com/LucasSantana-Dev/Lucky/commit/6e46cd7ab193dedbff4a7b62ac0c6060489a4607))
* **security:** add security headers + csp report-only ([#1283](https://github.com/LucasSantana-Dev/Lucky/issues/1283)) ([#1315](https://github.com/LucasSantana-Dev/Lucky/issues/1315)) ([7413a1c](https://github.com/LucasSantana-Dev/Lucky/commit/7413a1cebe733cd62f583ed197cd3bba50428e82))
* **security:** collect CSP violations via report-uri sink ([#1283](https://github.com/LucasSantana-Dev/Lucky/issues/1283)) ([#1415](https://github.com/LucasSantana-Dev/Lucky/issues/1415)) ([6f68aa3](https://github.com/LucasSantana-Dev/Lucky/commit/6f68aa31b8d9a9582e36de85c77e32d58d8adfd5))
* skip-reason telemetry via emoji reactions on now-playing ([#1377](https://github.com/LucasSantana-Dev/Lucky/issues/1377)) ([5b1959f](https://github.com/LucasSantana-Dev/Lucky/commit/5b1959fd96057c396baf17f9929e6a32f9737eed))


### Bug Fixes

* add timeouts to unbounded external fetch calls ([#1333](https://github.com/LucasSantana-Dev/Lucky/issues/1333)) ([38dde55](https://github.com/LucasSantana-Dev/Lucky/commit/38dde55fb8631185fed7e3e025d94362fef68e13))
* **auth:** log session lookup failures in optional auth ([#1286](https://github.com/LucasSantana-Dev/Lucky/issues/1286)) ([ff2b3ab](https://github.com/LucasSantana-Dev/Lucky/commit/ff2b3ab9f3f06dd3b81194f4e3e3f8a113f523f5))
* **autoplay:** capture skip rejections (symmetric completion threshold) ([#1276](https://github.com/LucasSantana-Dev/Lucky/issues/1276)) ([c282414](https://github.com/LucasSantana-Dev/Lucky/commit/c282414346bf6c2247ed5d8a22c0c9bfcc5fdeb2))
* **autoplay:** key track start-time per track, not per guild ([#1275](https://github.com/LucasSantana-Dev/Lucky/issues/1275)) ([#1483](https://github.com/LucasSantana-Dev/Lucky/issues/1483)) ([0853a90](https://github.com/LucasSantana-Dev/Lucky/commit/0853a90412ed64c6e9cec7732311e5648cdb49f1))
* **autoplay:** provenance-aware genre guards open the seed neighborhood ([#1272](https://github.com/LucasSantana-Dev/Lucky/issues/1272)) ([405af1e](https://github.com/LucasSantana-Dev/Lucky/commit/405af1eae055f661a42310717c39adab6aa220a4))
* **autoplay:** weight popularity over name similarity in similar mode ([#1273](https://github.com/LucasSantana-Dev/Lucky/issues/1273)) ([cb24a7e](https://github.com/LucasSantana-Dev/Lucky/commit/cb24a7e9c6993b72be780c72710c524459f591d6))
* **backend:** bound pagination limit on leaderboard + starboard entries ([#1307](https://github.com/LucasSantana-Dev/Lucky/issues/1307)) ([c2b5cbe](https://github.com/LucasSantana-Dev/Lucky/commit/c2b5cbe2beceb2dc5761f74fb63eda03790de5d7))
* **backend:** degrade gracefully on external fetch timeouts ([#1342](https://github.com/LucasSantana-Dev/Lucky/issues/1342)) ([#1345](https://github.com/LucasSantana-Dev/Lucky/issues/1345)) ([5de7b69](https://github.com/LucasSantana-Dev/Lucky/commit/5de7b694e7215fd979ef506f66cb7d1f91067249))
* **backend:** log swallowed spotify search errors ([#1285](https://github.com/LucasSantana-Dev/Lucky/issues/1285)) ([#1318](https://github.com/LucasSantana-Dev/Lucky/issues/1318)) ([72a7431](https://github.com/LucasSantana-Dev/Lucky/commit/72a74317105f6ae6aedb817344f79bcf0a16b373))
* **backend:** replayed named creates return existing row ([#1320](https://github.com/LucasSantana-Dev/Lucky/issues/1320)) ([#1326](https://github.com/LucasSantana-Dev/Lucky/issues/1326)) ([be2b30c](https://github.com/LucasSantana-Dev/Lucky/commit/be2b30cdb69ad8d94665eb8ae2afb93c325bd5ce))
* **backend:** validate guildId snowflake on all 18 music routes ([#1297](https://github.com/LucasSantana-Dev/Lucky/issues/1297)) ([b93cfb5](https://github.com/LucasSantana-Dev/Lucky/commit/b93cfb565288a36bb9c0cbb36640eadb874505d6))
* **bot:** accurate reply when previous button has no history ([#1191](https://github.com/LucasSantana-Dev/Lucky/issues/1191)) ([#1331](https://github.com/LucasSantana-Dev/Lucky/issues/1331)) ([eb9b2ea](https://github.com/LucasSantana-Dev/Lucky/commit/eb9b2ea28b1f0581910f73833e09caec41f50f34))
* **bot:** bound all Spotify API fetches with an 8s abort deadline ([#1302](https://github.com/LucasSantana-Dev/Lucky/issues/1302)) ([b283159](https://github.com/LucasSantana-Dev/Lucky/commit/b2831594ecc1d456d6f683e89a2b22a996b9beb7))
* **bot:** catch resume errors in skip delayed play ([#1353](https://github.com/LucasSantana-Dev/Lucky/issues/1353)) ([#1354](https://github.com/LucasSantana-Dev/Lucky/issues/1354)) ([c2d2758](https://github.com/LucasSantana-Dev/Lucky/commit/c2d275872fbab168a1e7c603ca415ab3d3284c27))
* **bot:** catch settings fetch errors in idle disconnect scheduling ([#1361](https://github.com/LucasSantana-Dev/Lucky/issues/1361)) ([61b82e4](https://github.com/LucasSantana-Dev/Lucky/commit/61b82e4ce2f6f016b22ed5b0f6b672a4da55f0cb))
* **bot:** extend graceful bot-perm guard to mgmt + automod ([#1502](https://github.com/LucasSantana-Dev/Lucky/issues/1502)) ([1ee510d](https://github.com/LucasSantana-Dev/Lucky/commit/1ee510dd3773d7f55d5a0b7d7e2be7bc0e027c17))
* **bot:** graceful bot-permission guard + moderation pilot ([#1498](https://github.com/LucasSantana-Dev/Lucky/issues/1498)) ([#1499](https://github.com/LucasSantana-Dev/Lucky/issues/1499)) ([e2664ce](https://github.com/LucasSantana-Dev/Lucky/commit/e2664ce97b6d99a63521036d3d4b5dbd0a051878))
* **bot:** harden youtube extractor registration ([#1468](https://github.com/LucasSantana-Dev/Lucky/issues/1468)) ([#1472](https://github.com/LucasSantana-Dev/Lucky/issues/1472)) ([2e7f1bb](https://github.com/LucasSantana-Dev/Lucky/commit/2e7f1bbec46aab6d68d19aa07a4a503027d304bd))
* **bot:** queue summary position is milliseconds, not seconds ([#1202](https://github.com/LucasSantana-Dev/Lucky/issues/1202)) ([#1330](https://github.com/LucasSantana-Dev/Lucky/issues/1330)) ([efa9800](https://github.com/LucasSantana-Dev/Lucky/commit/efa98005cafc9e4cbacfcd8cc7f28b7bd5e26b6e))
* **bot:** skip startup session restore into empty voice channel ([#1469](https://github.com/LucasSantana-Dev/Lucky/issues/1469)) ([dbcc08c](https://github.com/LucasSantana-Dev/Lucky/commit/dbcc08ce511b0f19b1bc2c490c584113485e59b3))
* **bot:** thread real Client into endGiveaway ([#1383](https://github.com/LucasSantana-Dev/Lucky/issues/1383)) ([#1388](https://github.com/LucasSantana-Dev/Lucky/issues/1388)) ([d3b274a](https://github.com/LucasSantana-Dev/Lucky/commit/d3b274afa694ae8b35e3052ba8a366afee32d98f))
* **bot:** wire setupwebmusichandler at startup ([#1321](https://github.com/LucasSantana-Dev/Lucky/issues/1321)) ([#1351](https://github.com/LucasSantana-Dev/Lucky/issues/1351)) ([dc68e7e](https://github.com/LucasSantana-Dev/Lucky/commit/dc68e7efce26598161380c60bedb1a728a72748d))
* **ci:** grant review-tools caller the scopes its reusables require ([#1424](https://github.com/LucasSantana-Dev/Lucky/issues/1424)) ([c215675](https://github.com/LucasSantana-Dev/Lucky/commit/c2156759754ed65cfecb8f8fa9b25f5347522f5c))
* **ci:** quality/Lint green again — core rules off for bot/shared at root lint ([#1364](https://github.com/LucasSantana-Dev/Lucky/issues/1364)) ([#1365](https://github.com/LucasSantana-Dev/Lucky/issues/1365)) ([cc2322f](https://github.com/LucasSantana-Dev/Lucky/commit/cc2322f0ed999ffe1aabd341b1371260ace718d5))
* **compose:** tag container logs so loki labels them by name ([#1476](https://github.com/LucasSantana-Dev/Lucky/issues/1476)) ([4e956df](https://github.com/LucasSantana-Dev/Lucky/commit/4e956dfaad3ab88ea4d7d1f2db5874b3535f4cdd))
* **deps:** bump multer to 2.2.0 to fix high-severity dos advisory ([#1493](https://github.com/LucasSantana-Dev/Lucky/issues/1493)) ([4d57ac8](https://github.com/LucasSantana-Dev/Lucky/commit/4d57ac87b0b016ffd8d79306c0705f1294c9a37a))
* **deps:** bump qs to 6.15.2 and hono to 4.12.25 (audit) ([#1295](https://github.com/LucasSantana-Dev/Lucky/issues/1295)) ([ae5d949](https://github.com/LucasSantana-Dev/Lucky/commit/ae5d949c2f756eb554a24621c952cd8021b7a580))
* **deps:** pin piscina 4.9.3 for high-severity rce advisory ([#1504](https://github.com/LucasSantana-Dev/Lucky/issues/1504)) ([10b68e6](https://github.com/LucasSantana-Dev/Lucky/commit/10b68e6597bae7c39286662293f1587780df0a30))
* **docker:** add C toolchain to deps-production for opus source-build fallback ([#1310](https://github.com/LucasSantana-Dev/Lucky/issues/1310)) ([5ed7f11](https://github.com/LucasSantana-Dev/Lucky/commit/5ed7f11e0747eef6f303d1aa8f3f1fe8889eb351))
* **download:** drop invalid --extract-flat flag from yt-dlp download ([#1488](https://github.com/LucasSantana-Dev/Lucky/issues/1488)) ([9d29144](https://github.com/LucasSantana-Dev/Lucky/commit/9d291441d59ce7a01e717ad04f6844ac3d8b7947))
* **frontend:** default add-to-discord cta to public application id ([#1495](https://github.com/LucasSantana-Dev/Lucky/issues/1495)) ([efda71e](https://github.com/LucasSantana-Dev/Lucky/commit/efda71e38c7152abb0d5fca2a708cbe960720ec4))
* **help:** split large command categories across embed fields ([#1489](https://github.com/LucasSantana-Dev/Lucky/issues/1489)) ([0fa5786](https://github.com/LucasSantana-Dev/Lucky/commit/0fa578646fe0671eda85eb6b36db076c6e0fafb1))
* **player:** warn not error on bridge exhaustion for unplayable tracks ([#1507](https://github.com/LucasSantana-Dev/Lucky/issues/1507)) ([d7a4a58](https://github.com/LucasSantana-Dev/Lucky/commit/d7a4a5885ffa74fe5cbf22819df08a4dbc53e729))
* **security:** bump vite 8.0.16 + form-data 4.0.6 for high advisories ([#1457](https://github.com/LucasSantana-Dev/Lucky/issues/1457)) ([58d21d5](https://github.com/LucasSantana-Dev/Lucky/commit/58d21d56ad437bb5526dd5dcc9e5af3603d4b310))
* **shared:** env-isolate environment.test.ts (no secret dumps) ([#1292](https://github.com/LucasSantana-Dev/Lucky/issues/1292)) ([588037c](https://github.com/LucasSantana-Dev/Lucky/commit/588037cf8b3a7424ad922b15d28aeb8548eb082e))
* **shared:** log db error in feature-toggle override read ([#1286](https://github.com/LucasSantana-Dev/Lucky/issues/1286)) ([#1411](https://github.com/LucasSantana-Dev/Lucky/issues/1411)) ([0dfc409](https://github.com/LucasSantana-Dev/Lucky/commit/0dfc4091c1e688569f656851b39f06716eecb4a0))
* **shared:** make read-then-write service paths atomic ([#1199](https://github.com/LucasSantana-Dev/Lucky/issues/1199)) ([#1340](https://github.com/LucasSantana-Dev/Lucky/issues/1340)) ([ba1b840](https://github.com/LucasSantana-Dev/Lucky/commit/ba1b840accb4858837c0b46e8018b4d1bcd53291))
* **shared:** normalize embed template name on gettemplate ([#1327](https://github.com/LucasSantana-Dev/Lucky/issues/1327)) ([#1350](https://github.com/LucasSantana-Dev/Lucky/issues/1350)) ([d221b57](https://github.com/LucasSantana-Dev/Lucky/commit/d221b577db03473f0930747362c65861aae501fa))
* **shared:** safe env parsing via parseIntEnv helper ([#1209](https://github.com/LucasSantana-Dev/Lucky/issues/1209)) ([#1335](https://github.com/LucasSantana-Dev/Lucky/issues/1335)) ([32e3684](https://github.com/LucasSantana-Dev/Lucky/commit/32e36849ac0b8c9b3e839fc24a97f1f6c1972376))
* **shared:** validate guildautomation json on read ([#1194](https://github.com/LucasSantana-Dev/Lucky/issues/1194)) ([#1346](https://github.com/LucasSantana-Dev/Lucky/issues/1346)) ([93d9eea](https://github.com/LucasSantana-Dev/Lucky/commit/93d9eea104c989485b125eb2de494a8032c2f6b4))
* **spotify:** log oauth token-exchange failures ([#1286](https://github.com/LucasSantana-Dev/Lucky/issues/1286) track b) ([8306c35](https://github.com/LucasSantana-Dev/Lucky/commit/8306c35b19587d5b59e8092c0e245a2ed087b658))
* **twitch:** re-subscribe to EventSub after unexpected reconnect ([#870](https://github.com/LucasSantana-Dev/Lucky/issues/870)) ([#1395](https://github.com/LucasSantana-Dev/Lucky/issues/1395)) ([78a30f3](https://github.com/LucasSantana-Dev/Lucky/commit/78a30f31b9e97bd9e5fe86397ce5bdca272c0c10))
* **twitch:** refresh bot subscriptions on web add/remove ([#870](https://github.com/LucasSantana-Dev/Lucky/issues/870)) ([939d4b3](https://github.com/LucasSantana-Dev/Lucky/commit/939d4b3721158d0c52c2f9c7944709baf38d35c0))
* **web:** clear auth check promise on settle, not via 100ms timer ([#1311](https://github.com/LucasSantana-Dev/Lucky/issues/1311)) ([5cc8eef](https://github.com/LucasSantana-Dev/Lucky/commit/5cc8eefd7d83a5319175b056616ffe097a031299))
* **web:** report swallowed member-context fetch error to Sentry ([#1286](https://github.com/LucasSantana-Dev/Lucky/issues/1286) B3) ([#1416](https://github.com/LucasSantana-Dev/Lucky/issues/1416)) ([85f141d](https://github.com/LucasSantana-Dev/Lucky/commit/85f141d7926ef9eeec4a1195dda9702df25d7c02))
* **web:** route handled errors to Sentry, enforce no-console ([#1296](https://github.com/LucasSantana-Dev/Lucky/issues/1296)) ([a34e777](https://github.com/LucasSantana-Dev/Lucky/commit/a34e777d1627ad3a2715b49f211c4b7bd3e74266))


### Performance Improvements

* **bot:** bound external scrobbler track cache with lru+ttl ([#1282](https://github.com/LucasSantana-Dev/Lucky/issues/1282)) ([#1316](https://github.com/LucasSantana-Dev/Lucky/issues/1316)) ([7f29efc](https://github.com/LucasSantana-Dev/Lucky/commit/7f29efce0ea9ad0b6ad1dff6edfae57d4f15b2f8))
* **shared:** batch recommendation telemetry counts in one groupBy ([#1308](https://github.com/LucasSantana-Dev/Lucky/issues/1308)) ([e5a5973](https://github.com/LucasSantana-Dev/Lucky/commit/e5a5973d9c25d5926ab576b13265fe05c2d87032))

## [Unreleased]

### Added
- feat(taste): musical taste in wrapping grids with one For you feed filtered by artist, missing artist photos filled in
- feat(taste): musical taste page with Deezer similar artists and search, one name per page, endless similar shelves, artist menu (play now, queue), one-tap remove in Edit mode
- feat(frontend): the Musical taste page is laid out as shelves: artists you like, a "Similar to" shelf for each of them and for the server's most played, the server's most played with play counts, artists to discover and a "Don't recommend" list; like and don't-recommend save at once with undo, and clicking an artist opens its similar shelf (#3655)
- feat(frontend): the song suggestions in Search & Play and the header search have a play button (and Shift+Enter) that plays the song right away, skipping the current one like `/play now:true`; picking a row or Enter still queues it
- feat(frontend): connect and sign-in buttons use each service's own color and logo: "Sign in with Discord" is Discord blurple, the landing CTA shows the Discord mark, Twitch add/save buttons use Twitch purple, linked Spotify/Last.fm states show the service logo, and Spotify green follows the current #1ED760
- feat(recap): the recap scheduler stores each finished week of every guild that played (plays, skips, time listened and the top 50 tracks and artists, no user ids) in a new `recap_weeks` table that the 30-day history sweep leaves alone, so a yearly retrospective has data; its first run back-fills the weeks still in the history
- feat(bot): when a new song starts and 5 or more messages have buried the music controls, the bot posts them again at the bottom and takes the buttons off the old message (it is never deleted); in a quiet channel it still updates the same message (#3057)
- feat(bot): `/play` queues a whole album when asked for one ("album esquinas anavitória completo"): it finds the Spotify album whose name is in the request and plays all its tracks, and falls back to the normal song search when none matches (#3053)
- feat(bot): the bot posts its public slash commands to discordbotlist.com once per start (with `DISCORDBOTLIST_TOKEN`), so its listing page shows the command list, retrying each 30-minute tick until the site accepts it (#3015)
- feat(bot): the server count is also posted to discordbotlist.com and discord.bots.gg every 30 minutes, each enabled by its own `DISCORDBOTLIST_TOKEN` / `DISCORD_BOTS_GG_TOKEN`, with one info log and no requests when neither is set (#2751)
- feat(bot): music messages are compact: `/play`, now playing, `/skip`-style replies and stream failures are one line each, `/queue` is a single card with a "N songs in queue • Total duration" footer, the now-playing message has one button row with a "More" button for the full controls, and skip-reason reactions only appear on autoplay picks; the `/play` reply, now-playing message, `/queue` card and failure notices follow the server language (en, es, pt-BR), while the `/skip`-style status labels stay English for now (#3009) (#3007)
- feat(bot): ASMR is blocked on every server: `/play` and `/playtop` refuse it with a message, autoplay never picks it, and ASMR tracks added another way (album, artist, playlist, dashboard) are removed from the queue (#3000)
- feat(bot): `/play` expands Spotify share links (`spotify.link`, `spotify.app.link`) to the open.spotify.com link, and a Spotify artist link queues that artist's top tracks like `/artist` instead of replying that the link is not supported

### Fixed
- fix(admin): a 24/7 server holding its paused track in an empty call shows as "24/7, empty call" on the Live panel and no longer counts as a session playing now or in the listener totals (admin panel and public /stats) (#3820)
- fix(bot): Back works again in `/queue`, `/control` and the now-playing panel: on a repeating queue (whose history stays empty) it goes to the last song of the queue, and shuffling no longer wipes the history (#3679)
- fix(play): `/play` never plays a video that is not the song the Deezer catalog named; a soap trailer played for a Kanye request and steered the autoplay into metal. With no matching hit it tries SoundCloud, then the old search (#3669)
- fix(bot): the web player's volume slider changes the volume: the transition fade wrote the old level back on its next tick (every 200 ms, all track long), so only `/volume` worked; a volume chosen from either now also lasts across tracks instead of going back to 50 on each new one, and the panel shows the chosen level instead of the fade's current step
- fix(web): the web player shows the right time (the bot sends milliseconds, the player read seconds: Purple Rain showed 8750:00), loads Deezer covers and artist photos (the site CSP blocked the Deezer CDN) with the YouTube frame or a note tile when an image fails, and the volume slider sends one change when released instead of one per pixel, with mute and a percentage (#3654)
- fix(bot): the Stop button on the music panel and the web player's Stop no longer bring the music back 30 to 90 s later when someone is still in the call: like `/stop`, they mark the stop as intentional and drop the saved session before ending it (#3645)
- fix(spotify): with `SPOTIFY_INTEGRATION` off (the default), the Spotify account integration is hidden everywhere: no Spotify item or `/spotify` page in the panel, no `/spotify` command, no Spotify fields or relink hint in `/taste`, and autoplay no longer reads linked accounts; playing Spotify links is unaffected (#3506)
- fix(lastfm): every linked listener in the voice call who is not deafened now gets now-playing updates and scrobbles, not only whoever requested the song; read calls log the Last.fm error code and pause for 15 minutes after a 403 (Last.fm requires Pro for API keys since 2026-12-01) and 2 minutes after a rate limit; a failed link exchange is logged (#3505)
- fix(deps): cross-spawn 7.1.2 to pick up the GHSA-ghv9-86vm-4v8m advisory fix, which the Security check blocks on
- fix(recap): the weekly recap, its card and the mix button add up the uploads of one song ("Song (Official Video)" by "ArtistVEVO" and "Song" by "Artist - Topic") and the credits of one artist ("Artist, Guest", "Artist feat. Guest") before ranking the top tracks and artists, using the same song key as dedupe and votes, and show the cleaned title and artist name
- fix(infra): a deploy no longer restarts a healthy bot while people are listening; it waits until no session has listeners (up to 4 hours), except when the database schema changed or on a rollback, and `force_bot_restart` on a manual deploy skips the wait (#2872)
- fix(bot): the weekly recap logs how long the card's track query and cover fetch took, how many covers timed out or were skipped, and the event-loop lag during each, to tell a blocked bot from a slow CDN; the bot memory alert now fires at 85% of the limit for 10 min instead of 90% for 15 min (#3309, #2875)
- fix(bot): bot messages sent to Sentry are titled "<category>: <message>" ("music.youtube-extraction: YouTube extraction exhausted all fallback stages") instead of "captureMessage", reading `category` from tags or extras; an uncategorized message uses "message" as its category, and a categorized message without its own fingerprint is grouped by category and call site (#3344)
- fix(bot): the `/recap` error for an unsupported channel now says a text channel or a voice channel chat is accepted, in en, es and pt-BR (#3247)
- **bot**: an isolated YouTube bot-check no longer sends the next 15 min of plays to the slower yt-dlp cookies path; it takes two bot-checks within the window to skip the plain attempt (#3333)
- fix(bot): when the YouTube search for a Spotify track retries with a broader query, it keeps the version the Spotify title asks for ("Duvet - Acoustic" searches for the acoustic recording instead of only finding the original) (#3276)
- fix(bot): `/skip` no longer reports an error when only the autoplay feedback prompt fails after a successful skip, and two `/skip` calls racing on the same song skip it once instead of also skipping the next one (#3279)
- fix(bot): the `/skip` "DJ Only" refusal is private again: the DJ check runs before the public defer, so only the member who tried sees it (#3278)
- fix(bot): SoundCloud results whose audio is DRM encrypted are skipped before matching, so the bridge no longer spends a yt-dlp attempt on an upload that can never play (#3281)
- fix(bot): when autoplay finds no candidates and has no session history left to replay (for example after a restart restores a queue), it replays a few non-skipped songs from the server's saved play history instead of letting the queue stall (#3277)
- fix(bot): the SoundCloud fallback accepts a re-upload that names the artist and runs within 3 s of the track (or the artist's own upload under a shorter title), and a stage that simply finds no match logs at debug; the rejected candidates are reported once, in `Bridge: all stages exhausted` (#3275)
- fix(bot): `/repeat` drops its `times` option, which promised a fixed number of repeats but looped forever; track and queue repeat now say plainly that they repeat until turned off (#3268)
- fix(bot): `/voteskip` counts only votes from members still in the voice channel, so a voter who left no longer helps pass the skip (#3267)
- perf(backend): the dashboard server list (`GET /api/guilds`) reuses each member's Discord roles for 30 seconds per server and resolves at most 5 servers at a time, so reloading it no longer repeats one Discord member lookup per server (#3286)
- fix(bot): ending a music session (stop, leave, idle disconnect, a voice disconnect or the bot leaving the server) clears that server's autoplay refill counter, settled refill lock and session mood cache, so they no longer pile up per server or carry into the next session (#3280)
- fix(bot): autoplay no longer rejects every Spanish candidate while the session history is still empty: the cross-locale veto now lets through the playing artist's own tracks, and Latin candidates when the playing track itself reads Spanish (by title or a language-specific Last.fm tag). A restored session where every source returns nothing can still stall (#3277)
- fix(backend): Discord OAuth tokens in webapp sessions are encrypted at rest (AES-256-GCM, new `SESSION_TOKEN_KEY`, required in production), and the session file fallback now writes asynchronously and atomically
- fix(backend): editing, toggling or deleting an auto message from the dashboard only works on that guild's own messages; an id from another guild returns not found
- fix(backend,bot): Twitch notifications and auto messages only accept a channel from the same guild; the dashboard refuses another guild's channel and the bot skips stored notifications that point outside their guild
- fix(backend): the public support form caps report text at 4000 characters and short fields at 64, checks that an attached screenshot really is a PNG, JPEG or WebP image, and allows 10 reports per hour from one address
- fix(bot): music controls (`/stop`, `/skip`, `/voteskip`, `/clear`, `/volume`, `/leave`, `/move`, `/repeat`, `/previous`, `/effects`, `/autoplay skip|clear`, `/pause`, `/seek`, `/shuffle` and the player buttons) only work for members in the bot's voice channel (members with Manage Server can use them from anywhere); others get a private, translated refusal (#3266)
- fix(backend): the Twitch follower-link route only accepts `INTERNAL_API_KEY` (compared in constant time), internal notify posts only to channels in `LUCKY_NOTIFY_CHANNEL_IDS`, and bot messages sent through the backend never ping @everyone, roles or users (#3300)
- fix(backend): the live music stream releases its heartbeat when the browser disconnects during the initial state load, and each user can keep at most 3 streams open per server (extras get 429)
- fix(backend): logout is now `POST /api/auth/logout`, so a link or image on another site can no longer sign a dashboard user out, and the API no longer parses form-encoded bodies it never used
- fix(bot): `/ban`, `/kick` and `/mute` refuse to act on the server owner, on yourself, or on a member whose top role is equal to or higher than the moderator's; before, any moderator could act on an admin whenever the bot's role was higher
- fix(bot): `/bulk-kick` and `/bulk-remove-role` refuse a role equal to or higher than the moderator's top role, and the background job skips members at or above the top role of the moderator who started it (the guild owner is exempt from both); before, a moderator could mass-kick or strip a role above their own
- fix(backend): signing in with Discord now issues a new session cookie instead of reusing the one from before login
- fix(bot): `/play` with a link no source can play (a Spotify artist page, Deezer, TikTok...) now says the link isn't supported and lists what plays, instead of showing an internal extractor error (#3264)
- fix(bot): autoplay no longer plays karaoke backing tracks: its artist fallback keeps only the current artist's songs, and titles like "(made popular by …)", "(In the Style of …)" or "[backing version]" count as another version (#3065)
- fix(backend): the Discord sign-in callback no longer writes part of the login code to the debug log
- fix(bot): after a restart the restored session keeps autoplay on (the guild's setting), so music continues after the restored song instead of stopping (#3061)
- fix(bot): the `/play` album detection trims punctuation with a linear scan instead of a regex that could backtrack on long punctuation runs (#3059)
- fix(bot): Spotify searches no longer rank for the US market, which buried Brazilian results ("album esquinas anavitória completo" played an unrelated US track); `SPOTIFY_MARKET` can still pin a market (#3055)
- fix(bot): `/play` no longer swaps a live or remix top hit for an unrelated song: it only moves up a marker-free result titled exactly like the top hit once its version marker is removed, so "ai ja era jorge e mateus" plays Jorge & Mateus instead of Racionais (#3051)
- fix(bot): a `/play` sent while the next song is still loading no longer lets the autoplay pick queued behind it play before the request (#3047)
- fix(bot): after a restart the restored queue no longer replays the songs autoplay had queued before it, which could come from an older build and have nothing to do with the request; the playing song resumes and autoplay picks fresh ones (#3044)
- fix(bot): autoplay keeps only the matching artist's result for each Last.fm similar track, so lyric re-uploads and tracks that merely share words with the song ("Roselita" after Rosalía) no longer fill the queue (#3042)
- fix(bot): autoplay catches covers and other versions whose title carries a suffix like "(BBC)" or "- ...Revisited", no longer replays a song that just played under another version, and treats an artist's official channel ("Queen Official") as that artist (#3040)
- fix(bot): `/play` forgives a typo in the song or artist name ("eesquinas anavitorias" now prefers ANAVITÓRIA's "Esquinas" when the search returns it), while exact spellings still win (#3038)
- fix(bot): disconnecting the bot from the voice channel now clears its queue, so the next `/play` starts fresh instead of resuming the old requests and autoplay picks (#3035)
- fix(bot): autoplay no longer picks another version of a song you just heard: a re-upload with a different title ("Kill Bill (SOS Tour Recap)", "Good Life" after "Good Life ft. T-Pain") counts as the same song, and cover, tribute, karaoke and mashup uploads are skipped unless you are already listening to one (#3031)
- fix(bot): autoplay no longer picks another artist's cover of a song when the original is among its candidates (for example Shinedown's "Simple Man" after Lynyrd Skynyrd); it plays a related song instead (#3029)
- fix(bot): after a restart the restored queue no longer plays every song twice: the startup restore and the voice-connection restore both rebuilt the same queue at once (#3026)
- fix(bot): SoundCloud searches now really reach SoundCloud in `/play`, `/playtop`, `/artist`, the onboarding station, dashboard play and autoplay seeding: the YouTube extractor was claiming them, so `/play` searched YouTube twice and failed with a YouTube "No results found" (#3021) (#3022)
- fix(backend): clicks from the discordbotlist page are attributed to discordbotlist: the site appends its own `utm_source=discordbotlist.com` to the listing link, and the repeated key was read as no source
- fix(backend): guild adds through the landing invite record their source again: Discord returns an empty `scope` in the token response of a bot add, which the validator rejected, so every attributed add since #2750 was dropped; a source with pasted punctuation (a trailing backtick, quote or period) is no longer read as unknown
- fix(bot): music embeds are colored by what the bot did (now playing, queued, skipped, paused, resumed, previous, replay, seek), not by the source platform, so back-to-back replies no longer look the same; the source keeps its badge in the Source field (#2998)
- fix(bot): `/play` picks the right track when the artist follows the song name, and autoplay seeds retry a swapped "Song - Artist" upload title only after a genuine empty Last.fm result (#2935)
- fix(bot): a Spotify 429 block now survives restarts (kept in Redis), and `/play` and autoplay skip Spotify while it is blocked, with autoplay capped at 5 Spotify searches per refill (#2971 #2972)
- fix(bot): the yt-dlp block breaker only opens on 403 or bot-check failures across distinct videos (timeouts and empty results need 4 within 15 minutes), stream-failure embeds are batched per guild each minute, and yt-dlp is pinned in the image (#2973 #2975)
- fix(bot): the music watchdog replays the stalled track instead of skipping to the next one, and `/skip` acknowledges the command before doing work so the autoplay feedback prompt no longer fails (#2976 #2977)
- fix(bot): yt-dlp is stopped when a skipped or stopped track drops its stream, so idle yt-dlp processes no longer pile up until the container runs out of memory (#2979)
- fix(bot): after `/skip`, a requested song that is still loading now plays instead of being replaced by the autoplay pick queued behind it (#2996)
- fix(bot): YouTube plays start in about 3 s again: yt-dlp asks for the visionos client first, since the default clients now wait out a pre-roll ad and most starts timed out at 8 s
- fix(bot): `/playtop` and `/playskip` expand SoundCloud short links and strip SoundCloud `?in=` and YouTube Mix context like `/play` does, so a link that works on `/play` works on them too
- fix(bot): `/playlist collaborative` enable, disable and reset need the DJ role or Manage Server (Manage Server when no DJ role is set), and the per-user request limit now also applies to `/playtop`, `/playskip`, `/album` and `/artist`

## [2.17.0] - 2026-06-08

### Added
- feat(shared/bot/backend/web): support-report intake — `/support` flow with image + context, surfaced from command error embeds with a correlation id, backed by intake + admin routes with staff notification and an admin report view (#1228 #1240 #1241 #1245)
- feat(autoplay): ground autoplay on Last.fm seed-similarity + genre-conditioned scoring to stop drift to mainstream/unrelated music (#1268)
- feat(deploy): SHA-pinned deploys with automatic rollback on post-deploy health failure (#1230)
- feat(observability): deploy markers, heartbeat, and burn-rate alerts (Layers 1-3); capture escaping errors to Sentry at chokepoints (#1103 #1229)
- feat(web): per-route SEO metadata + sitemap, robots, and og-image (build-time, meta-only) (#1131 #1132)
- feat(levels): show member display names on the leaderboard instead of raw Discord ids
- feat(autoplay): quick-wins batch — mood-cache clear, provider telemetry, accept-rate; queueResolver telemetry pilot (#1100 #1102)

### Changed
- refactor(shared/bot): decommission Redis as source of truth — move track history, named queues, music session snapshots, guild counters, guild settings, and provider-health to Postgres/in-memory; drop the moderation, role-access, custom-command, and AutoMod-spam Redis caches (#1112 #1113 #1114 #1115 #1116 #1117 #1149 #1150 #1151)
- refactor: overengineering cleanup — remove dead code (legacy GuildAutomation execution service, vercel flags, unused hooks), honest web GA apply (records plan, no fabricated results), and usage telemetry (#1263)
- perf(bot): bound autoplay Maps and parallelize replenisher awaits; bound previously-unbounded `findMany` queries (#1214 #1215)
- refactor(shared/bot): consolidate `formatDuration`, remove dead interaction-reply utils, and drop a buggy token-overlap similarity util (#1212 #1216 #1246)

### Fixed
- fix(autoplay): lastfm-similar scores were crushed ~100× by a `match/100` bug; music guild FK P2003 prod write failures (snapshots + counters) re-targeted to `guilds.discordId` (#1269 #1270)
- fix(bot): lifecycle hardening — stop schedulers/timers and clear the presence interval on shutdown, reject (not resolve-null) the session-restore race, tear down the Discord client on init-step failure, and catch floating `setTimeout` promises (#1170 #1171 #1180 #1205 #1218)
- fix: resilience — bound external calls behind timeouts (Discord-429 storm + Musical-Taste hang), guard unsafe external API responses, and surface Redis init errors instead of swallowing them (#1141 #1176 #1217)
- fix(deploy): webhook mount, short-tag pinning, last-good persistence + rollback sha, and nginx health port; export missing `@lucky/shared` subpaths for prod ESM resolution (#1105 #1231 #1232 #1234 #1235 #1236 #1248 #1250)
- fix(shared): data integrity — wrap `ModerationService.createCase` in a transaction, make `LevelService.addXP` atomic, and Zod-validate embed data before persistence (#1167 #1168 #1178 #1179)
- fix(backend): assert required env vars at startup, enforce Discord-snowflake validation on guild routes, restrict the CORS allowlist to first-party hosts, and wrap Spotify routes in `asyncHandler` (#1169 #1172 #1219 #1247)
- fix(web): web-audit batch — settings response envelope, Levels RBAC + swallowed-fetch surfacing, Guild Automation dual-reject error state, RepoCard real stats, YouTube unavailability, dead featuresStore code, language dropdown (#1142 #1143 #1144 #1145 #1146 #1147 #1254)
- fix(bot): startup restore + watchdog scan Postgres (not Redis); expand SoundCloud short links and validate text channels before send (#1118 #1119 #1177 #1253)

### Security
- fix(security): redact secrets/PII from logs (#1220)
- security(backend): trim auth tokens/secrets before empty-checks (#1252)

### Internal
- ci: retire CodeRabbit (paid) and adopt cubic (free on public repos) as the codebase-aware AI reviewer; PR-Agent + claude-review remain. Removes `.coderabbit.yaml`. Amends ADR 2026-05-21.
- chore/ci/docs/test: assorted CI, dependency, documentation, and test-suite maintenance across the cycle.

## [2.16.0] - 2026-05-28

### Added
- feat(autoplay): record the selected autoplay mode (similar/discover/popular) on recommendation telemetry rows, enabling per-mode acceptance analysis (Phase D prerequisite) (#1096)
- feat(autoplay): guild skip-rate circuit breaker — pauses autoplay replenishment when a guild's rolling 24h skip-rate exceeds 60% (minimum sample of 5 resolved outcomes), posts a one-time notice to the music channel, and auto-resumes on the next manual `/play` (#1097)

### Changed
- test(shared): make the `packages/shared` Jest coverage gate honest — measure full runtime source (drop the broad `src/services`/`src/utils` exclusions) and set the threshold to the real floor (89/89/90/89) (#1076)

## [2.15.2] - 2026-05-28

### Fixed
- fix(deploy): move `prisma` CLI from devDependencies to dependencies so it ships in the production backend/bot images. The deploy-time `prisma migrate deploy --config prisma/prisma.config.ts` and the bot container startup both load `prisma.config.ts`, which imports `prisma/config` — that subpath must resolve in the production `node_modules`. It was only present by a hoisting accident that the #944 lockfile regen corrected, silently breaking every homelab deploy after that with `Cannot find module 'prisma/config'` → `MIGRATION_FAILED`.
- fix(build): pin `esbuild` to a single version (`0.27.3`) via `overrides`. Promoting `prisma` to a production dep pulled `tsx` (via `@prisma/dev`) into the `--omit=dev` image, where its nested `esbuild@0.28.0` collided with the hoisted `esbuild@0.27.3` and failed the binary-version postinstall validation. Unifying the version removes the dual-version conflict that caused the recurring esbuild build failures.

## [2.15.1] - 2026-05-28

### Fixed
- fix(backend): add primary redis cache read-through to `GuildAccessService.fetchUserGuilds` — every request was hitting Discord's `/users/@me/guilds` unconditionally, causing the 429 rate-limit storm (LUCKY-27, LUCKY-28) (#1078)
- fix(bot): unarchive idle discord thread before syncing the ai-dev-toolkit board; skip cycle gracefully if unarchive is not permitted, preventing recurring `DiscordAPIError[50083]` (LUCKY-3G) (#1078)

## [2.15.0] - 2026-05-24

### Added
- feat(frontend): ServerLogs + ServerSettings UI pages — view live container logs and edit server config from the dashboard (#965)
- feat(guild-automation): wire AutoMessages executor into the execution service; full apply path now flows through the Module Executor seam (#950)

### Changed
- ui(admin,config): redesign Admin + Config pages with full test coverage (#970)
- ui(entry-funnel): redesign Login + ServersPage; all tests passing (#967)
- ui(automation): redesign CustomCommands + GuildAutomation with full test coverage (#969)
- ui(integrations): add Spotify + LastFm test coverage (#968)
- refactor(bot): introduce `AutoplayContext` value object — removes primitive obsession in the autoplay pipeline (#983)
- refactor(shared): split `GuildAutomationService` into `GuildAutomationOrchestrator` + `GuildAutomationRepository` (#982)
- refactor(bot): extract `MessagePipeline` handler chain from the command dispatch layer (#981)
- refactor(artists): extract `ArtistSuggestionService` from the route handler into a testable service (#980)
- refactor(musicRecommendation): collapse multi-entrypoint engine to a single `recommendTracks` function (#979)

### Fixed
- fix(ci): add `lucky-bot` to required containers, remove dead unhealthy-grep before HEALTHCHECK TTL, add bot health poll after API checks (#1054)
- fix(bot): healthcheck now polls the Discord gateway (`/healthz` HTTP 200) instead of the Redis TCP port — catches real bot connectivity loss (#1047)
- fix(ci): post `error` commit status on deploy lock contention so CI sees the failure instead of timing out silently (#1052)
- ci(deploy): add "Wait for homelab deploy completion" step on the `docker_rebuilt=true` path — closes the race where CI went green before `deploy.sh` finished the bot health poll (#1056)
- fix(ci): surface async deploy outcomes via GitHub Statuses API (`homelab-deploy` context) — `deploy.sh` now posts `pending` → `success`/`failure` (#1046)
- fix(ci): hard-fail `deploy.sh` on sustained HTTP 429 from the OAuth endpoint instead of treating it as a successful deploy (#1045)
- fix(ci): lockfile-hash BuildKit npm cache key to prevent esbuild version mismatch across concurrent jobs (#1016)
- fix(ci): archive squash-merged release branches instead of failing the fast-forward job (#946)
- fix: resolve Prettier syntax error in `queueManipulation.spec.ts` (#985)

### Internal
- chore(backend): delete orphaned automod templates constant (#1053)
- test(bot): add YouTube smoke tests for search + playlist flows (#948)
- test(bot): Phase 4 test cleanup — ~93 tests removed (2,853 → 2,760); replace delegation-only specs with focused behavioural tests (#956–#1035)
- chore(bot): tighten coverage gate to 65.8/63.5/62/66.7 after Phase 4 cleanup (#996)
- chore: wire husky + lint-staged + `tsc --noEmit` pre-commit hook (#1007)
- chore: OSS positioning — portfolio framing, `SECURITY.md`, ADR-first README (#952)
- chore: repo organisation — untrack machine-local AI config, move release cadence docs (#951)
- ci: promote `madge` circular-dep gate to blocking on `main`
- docs: ADR for branch protection required checks (#949)
- docs: add decision records for May 23 refactor batch (#1040)
- chore(deps): routine dependabot bumps — actions, dev tools, production patches (#971–#977, #1042)

## [2.14.1] - 2026-05-23

### Fixed
- fix(docker): include repo-root `CHANGELOG.md` in the frontend build stage context — resolves broken production frontend image since v2.13.0 (#937)

### Internal
- ci: split sequential `quality-gates` job into four parallel test jobs; absorb `sonarcloud.yml` into `ci.yml` — tests run once with coverage, SonarCloud downloads artifacts. PR wall time ~8–10 min vs ~13–15 min (#942)
- chore(tests): three-phase bot + backend test cleanup — ~77 tests + ~5k LOC removed (#938 #939 #940)
- chore: add `.husky/post-merge` hook to auto-prune local branches whose remote was deleted (#941)

## [2.14.0] - 2026-05-22

### Added
- feat(bot): autoplay closed-loop telemetry writers (Phase B of the recommendation roadmap, ADR `2026-05-21-autoplay-recommendation-roadmap`). `recordRecommendationPick` inserts a `Recommendation` row at every autoplay pick (wired via the new `markAndRecordAutoplayTrack` wrapper in `diversitySelector.addSelectedTracks`); `recordRecommendationOutcome` flips `isAccepted`/`isRejected` on `playerFinish` (played > 30%) and `playerSkip` (< 5s). Thresholds exported as `OUTCOME_ACCEPT_PLAY_RATIO` / `OUTCOME_REJECT_EARLY_SKIP_MS` for Phase C tuning. All telemetry is non-throwing; failures never block queue replenishment or player events. (#933)
- feat(backend): autoplay telemetry read path — `GET /api/guilds/:guildId/recommendations/history?days=<n>` (Phase C of the recommendation roadmap). Returns per-source acceptance rate + global summary aggregated over the requested window (default 7 days, clamped to [1, 30]). Backed by the new `recommendationTelemetryReadService` in `@lucky/shared/services`. Read-only; zero regression risk. (#935)
- feat(download): cover and re-enable `/download` command behind `DOWNLOAD_VIDEO` / `DOWNLOAD_AUDIO` toggles. 37 new tests + URL-hostname-parsing helpers to satisfy CodeQL substring-sanitization. (#930)
- feat(music): cover and re-enable collaborative playlist mode behind `COLLABORATIVE_PLAYLIST` toggle. 51 new tests. (#929)
- feat(management): add test coverage for `/customcommand`. 25 new tests, no behavioural change. (#928)
- feat(management): cover and re-enable `/embed` builder behind `EMBED_BUILDER` toggle. 19 new tests. (#927)
- test(bot/recommendation): cover 4 untested recommendation handlers. 18 new tests. (#926)

### Changed
- refactor(bot): break the last runtime circular dependency in `packages/bot/src` (Cycle C, #889) by extracting `getTrackAudioFeatures`/`audioFeatureCache` to `autoplay/audioFeatures.ts` and `buildVcContributionWeights` to `autoplay/vcWeights.ts`. Public surface preserved via re-export. madge runtime cycles: 2 → 1 (only the deferred type-only `types/CustomClient` cycle remains). Unblocks promoting `.github/workflows/madge.yml` to a blocking gate. (#931)
- refactor(bot/autoplay): break Cycles A + B residuals (partial #889) by extracting `queueMarkers.ts` and `candidateContracts.ts`. madge runtime cycles: 4 → 2. (#925)
- chore(prisma): repurpose unused `Recommendation` model for autoplay closed-loop telemetry (Phase A of the recommendation roadmap). Adds `RecommendationSource` enum, `signals: Jsonb`, `discordUserId`, and a `(guildId, source, createdAt)` aggregation index; drops the unused `algorithm` column. (#932)

## [2.13.0] - 2026-05-21

### Added
- feat(shared): Guild Automation Module Executor seam + AutoMessages pilot — `Capture / Diff / Apply` lifecycle behind a port; first executor (AutoMessages) composed at orchestrator roots (#901)
- feat(frontend): Sentry React SDK + Router v7 tracing + replay — production frontend observability (#876)
- feat(backend): Prometheus `/metrics` endpoint + request middleware (#875)
- feat(bot): Prometheus `/metrics` endpoint + guild count gauge (#873)
- feat(bot): track guild join/leave history (#872)
- feat(ci): trivy image-scan on docker-publish — Phase A audit-only (#883)
- ui(landing): self-hosted developer-tooling register redesign (#868)

### Changed
- refactor(backend): migrate `validate.ts` + `autoMessages` schemas to Zod 4 API — closes the Zod 3/4 drift that was masking the brace-expansion CVE patch (#919)
- refactor(bot): break Cluster A + D circular dependencies (#885)
- refactor(bot): break monitoring telemetry cycles (Cluster B, #886)
- refactor(bot): break Cluster C autoplay cycles (#888)

### Fixed
- fix(deps): patch `brace-expansion` 5.0.5 → 5.0.6 (CVE-2024-45049 / GHSA-jxxr-4gwj-5jf2) and `ws` to 8.20.1 (GHSA-58qx-3vcg-4xpx) — `npm audit` clean (#921)
- fix(shared): import jest globals explicitly in autoMessagesExecutor spec (#902)
- fix(security): apk upgrade `nginx-alpine` base on build to patch CVEs (#881)
- fix(ci): unblock postinstall scripts hitting GitHub API rate limit (#878)
- fix(ci): group `$GITHUB_STEP_SUMMARY` redirects in madge workflow to satisfy shellcheck SC2129 (#905)

### Internal
- test(shared): add `coverageThreshold` gate to `packages/shared/jest.config.cjs` — no-regression floor at current baseline -2% (statements=19/branches=16/functions=15/lines=18) (#909)
- chore(process): add Feature-removal sweep checklist to PR template + advisory dangerfile guard that flags PRs with removal-pattern commits missing the sweep (#908)
- chore(docker): join bot+backend to shared `lucky-monitoring` network (#877)
- chore(docs): delete AI-generated noise + add policy ADR (#879)
- chore(docs): wire up AI-doc policy enforcement (gitignore + pre-commit) (#880)
- ci(madge): audit-only circular-deps gate (#887)
- docs(adr): trivy image-scan in CI, keep Snyk dashboard only (#882)
- docs(adr): pick #871 (bot circular-deps) as next refactor-pipeline target (#884)
- docs(adr): backend Zod 3 → 4 migration rationale + plan
- docs(adr): replace plan-limited PR review tools — drop Snyk/Greptile/CodeRabbit, adopt OSV-Scanner
- docs(adr): DiscordWriteAdapter port for Module Executors (design)
- docs(context): add `CONTEXT.md` with Module / Interface / Adapter / Seam vocabulary + Guild Automation glossary

## [2.11.0] - 2026-05-15

### Added
- feat(reliability): yt-dlp 3× exponential backoff + snapshot restore 2s timeout — hardens audio extraction against transient failures and bounds player restart latency (#850)
- ui(landing): redesigned with /ui-expert four-gate workflow — Vercel grid background + Stripe-style asymmetric scale strip + Notion-warm FAQ; named anchors enforced via slop audit
- ui(dashboard): asymmetric Stripe-style KPI hero + Linear-style Quick Actions list — replaces 4-tile identical-card layout with a focused information hierarchy

### Changed
- chore(docker): consolidate container surface — multi-stage Dockerfile, venv-packaged yt-dlp, node 22 alignment for frontend dev, /dev/tcp healthcheck for production-frontend, non-root nginx UID 101 (#848, #851, #856)
- refactor(compose): dedupe bot+backend env vars via `x-common-app-env` YAML anchor (#852)

### Fixed
- fix(docker): use /dev/tcp healthcheck in production-frontend stage to avoid wget/curl dependency (#851)

### Internal
- chore(ci): add explicit top-level `permissions:` to 8 workflows for least-privilege GITHUB_TOKEN scoping (#849)
- chore(ci): call org-wide reusable quality workflow — consolidates lint/typecheck/test/coverage gates (#855)
- chore(ci): smoke-test yt-dlp --version after bot image push to catch regression in audio pipeline (#854)
- docs(adr): Docker surface decisions — keep compose, keep node:22-alpine, consolidate Dockerfiles (#853)

## [2.10.0] - 2026-05-13

### Added
- feat(bot): Spotify API 429 retry with `Retry-After` header parsing — covers both delta-seconds and HTTP-date formats, hardened against unparseable values (#808)
- feat(autoplay): wire `recentSkipCount` into mood detection so the recommender adapts faster to user skips (#829)

### Changed
- refactor(autoplay): replace `reason` string with structured `RecommendationBasis { source, signals[] }`; serialization boundary via `serializeBasis()` (#830)

### Fixed
- fix(autoplay): block Spanish-language gospel tracks from autoplay when Last.fm is not linked, using Spotify-genre fallback and detector hardening (#818, #819, #820, #827)
- fix(autoplay): prioritize user tracks + Spotify-liked seeds, add sertanejo genre filter, expand Last.fm limits (#817)
- fix(lastfm): resolve canonical metadata for album art and multi-artist scrobbles (#821)
- fix(player): harden stream bridge error handling and add 57 missing tests covering reconnect + format negotiation
- fix(autoplay): remove YouTube fallback from seed search to prevent cross-language drift (#827)

### Internal
- chore(ci): revamp PR review tooling — Claude review action + Danger rules + chilled CodeRabbit profile, delegated to org-level reusable workflows (#838)
- ci(bot): pin coverage threshold floor before phase-2 test cleanup (#835)
- ci: extend workflow triggers to `release/**` branches for trunk-based-with-release-branches flow (#816)
- test(player): add `streamBridge` and `soundcloudMatcher` test suites
- chore(deps-dev): bump dev-dependencies group with 14 updates (#833)
- chore(deps): bump trufflesecurity/trufflehog action SHA (#832)
- chore(deps): bump base image from `node:22-alpine` to `node:26-alpine` (#831)

## [2.9.0] - 2026-05-05

### Added
- feat(admin): admin panel with writable global feature toggles — per-toggle enable/disable via the web UI, backed by `GlobalFeatureToggle` DB table (#801)
- feat(bot): `/artist` and `/album` commands are now gated behind feature toggles — admins can disable them without a redeploy (#800)

### Changed
- docs: refresh roadmap for v2.8.0 and add Prisma migration guide (#802)

## [2.8.0] - 2026-04-20

### Added
- feat(music): `/artist` — browse artist info, top tracks, and related artists from Spotify
- feat(music): `/album` — search and browse albums with track listings and playback integration

## [2.6.148] - 2026-04-20

### Added
- feat(bot): `/social` — 6 roleplay subcommands (hug, pat, kiss, dance, bonk, wave) with deterministic GIF rotation by (sender, target, action, day). Targets other users or falls back to self-phrase. No Tenor API dependency, no env vars, auto-discovered (#731)
- feat(bot): `/leaderboard tracks|artists [limit]` — top N music plays per guild via the existing `trackHistoryService.getTopTracks/getTopArtists` aggregation. Medal emojis for top 3, padded rank for 4–10, empty-state handling (#733)
- feat(bot): `/birthday set|clear` — month + day only (no year, no age), new `MemberBirthday` Prisma model with `@@unique([guildId, userId])` + `@@index([guildId, month, day])`. Validates Feb 30 rejected, Feb 29 accepted (#738)

### Fixed
- fix(ci): force `npm ci` in `preactjs/compressed-size-action` — defaulted to pnpm when both lockfiles existed, breaking every PR with frontend changes (#726)

### Changed
- chore(backend): downgrade cached-guild fallback log from warn to info — the event is expected steady-state, not a problem (#741)

## [2.6.147] - 2026-04-20

### Fixed
- fix(artists): suggestions cache pre-warm now waits up to 30s for Redis client `isHealthy()` before doing work — without it the call fired at module import time before redis finished its handshake and silently no-op'd. Adds infoLog/warnLog at every branch so cache state is visible in logs (#734)

## [2.6.146] - 2026-04-19

### Fixed
- fix(artists): pre-warm popular-artists Redis cache at backend startup so `/api/artists/suggestions` doesn't take 9s and 503 every time on a cold cache. Sentry LUCKY-35 was firing post-v2.6.145 because users without `user-top-read` OAuth scope hit the empty 503 path consistently. Now the route serves popular artists from Redis within milliseconds (#724)

## [2.6.145] - 2026-04-19

### Fixed
- fix(artists): Discover tab no longer shows letter-only placeholders when Spotify is silent — drops the image-less STATIC_FALLBACK_ARTISTS path, returns 503 instead, and lets the existing frontend retry UI handle it (#721)
- fix(settings): saving an autoplay genre on a fresh guild no longer silently 500s — `updateGuildSettings` now upserts (mirrors `setGuildSettings`) so it seeds defaults on first write. Also unblocks every bot `/autoplay` subcommand for first-time guilds (#721)

## [2.6.144] - 2026-04-18

### Fixed
- fix(artists): static last-resort fallback when Spotify rate-limits every path (user-top-read scope missing on stale tokens + popular-search 429s + Redis cache cold) — adds 52 hardcoded artist names so the suggestions grid is never blank (#717)

## [2.6.143] - 2026-04-18

### Fixed
- fix(artists): cache the per-user merged top-artists (3 time-ranges) in Redis under `artist:user:top:v1:<discordUserId>` for 15 min — the suggestions endpoint was taking 9.8–10s on every page load (Spotify multi-time-range fetch + popular fallback) and tripping the frontend's 10s axios timeout (#715)
- fix(artists): bump axios timeout for `getSuggestions` to 30s as a cold-cache safety net (#715)

## [2.6.142] - 2026-04-18

### Fixed
- fix(artists): active tab's count badge now uses bg-white/20 + text-white so the count stays readable on the brand-colored button (was previously brand-on-brand → invisible) (#713)
- fix(artists): suggestions errors now show the actual error message + a "Try again" button; previously every failure (503, 500, network) was silently masked as the generic "No suggestions available" empty state (#713)

## [2.6.141] - 2026-04-18

### Added
- feat(artists): Musical Taste page now uses 3 tabs (Discover · Preferred · Blocked) with URL-synced state via `?tab=`. Each artist tile in Discover gets explicit hover Prefer (♥) and Block (✕) action buttons, separating the prefer/block intent from the related-artist expand. Sidebar label renamed "Preferred Artists" → "Musical Taste" (#711)

### Fixed
- fix(artists): suggestions grid now shows a loading spinner on first paint instead of briefly flashing "No suggestions available" (#711)

### Changed
- chore: rename sidebar entry to "Musical Taste" to match the redesigned page (#711)

## [2.6.140] - 2026-04-18

### Added
- feat(artists): YouTube Music-style Preferred Artists experience — 150-artist seed with multi-time-range Spotify top-artists merge (short/medium/long term), flat-feed inline expansion with recursive splice/collapse, new Preferred Artists section in the UI (click-to-delete), already-preferred artists filtered from related expansions (#709)

## [2.6.139] - 2026-04-18

### Fixed
- fix(artists): cache popular-artists fallback in Redis (1h) — Spotify search API was returning 429 (rate-limited) for every page load, causing `/api/artists/suggestions` to return empty `{artists:[]}` and the Preferred Artists page to show "No suggestions available". Cached fallback bundle bypasses Spotify entirely after first request (#707)

## [2.6.138] - 2026-04-18

### Changed
- feat(artists): Related Artists now expand INLINE in the main grid (Spotify-style) — clicking an artist inserts a "Fans of X also like" row directly below; replaces the side carousel. Filter excludes already-preferred / blocked artists. Per-tile hover state (no more shared pink-border bug). Preferred tiles show a clear white-wash + check overlay; blocked tiles show red-wash + X overlay (#701)

## [2.6.137] - 2026-04-18

### Added
- feat(artists): YouTube Music-style Related Artists with horizontal carousel, larger circular avatars, scroll-snap, and 30-artist fetch limit (#699)

### Fixed
- fix(artists): filter already-preferred artists out of Related view to prevent re-adding (#699)
- fix(frontend): drop double `/api` prefix on Save Preferences batch URL (was hitting `/api/api/...` → 404) (#698)

## [2.6.136] - 2026-04-17

### Fixed
- fix(artists): replace dead Spotify recommendations API with Last.fm `artist.getSimilar` fallback for Related Artists — Spotify deprecated `/v1/recommendations` and `/v1/artists/{id}/related-artists` for new apps in 2024 (404), so we fetch the artist name from Spotify, query Last.fm for similar artist names, then look each back up via Spotify search to recover image/popularity/genres for the UI (#696)

## [2.6.135] - 2026-04-17

### Added
- feat(spotify): `getUserTopArtistsAndTracks` API wrapper for user-top artists/tracks (#686)
- feat(spotify): user-seeds — extract + cache top artists/tracks/genres for autoplay (#687)
- feat(autoplay): spotify-taste-blend — candidate scoring with user taste boost (#688)

### Fixed
- fix(autoplay): replenish queue on exhaustion + suppress recovery on stale snapshot (30 min staleness guard) (#691)
- chore(backend): eliminate lint errors in GuildAutomationExecutionService via typed Prisma model casts (#690)

## [2.6.134] - 2026-04-17

### Added
- feat(frontend): Lucky neon-brand landing page redesign — prominent glowing maneki-neko hero, Sora/Manrope typography, lucide icons in colored orbs, pink/orange/purple neon palette, framer-motion micro-interactions with reduced-motion support, monospace stats with pulsing online dot (#693)
- feat(autoplay): genre preferences Wave A — per-guild genre seeds influence autoplay recommendations (#679)
- test(backend): comprehensive validate middleware unit tests (#689)

### Fixed
- fix(frontend): correct Discord application `client_id` on Add-to-Discord button — invite now opens the real Lucky bot authorize flow instead of showing "Unknown Application" (#692)

## [2.6.133] - 2026-04-17

### Added
- feat(music): voice channel status updates on track start (#660)
- feat(stats): public `/api/stats/public` endpoint + animated countup on landing page (#667)
- feat(autoplay): refactor — queueManipulation split into 6 autoplay modules (candidateScorer, diversitySelector, spotifyRecommender, lastFmSeeder, candidateCollector, replenisher) (#658, #659, #662, #668, #669, #670)

### Fixed
- fix(backend): SSE heartbeat leak on client disconnect — AbortController guard prevents writes to dead sockets (#666)
- fix(bot): LRU+TTL on audio-feature cache — prevents unbounded memory growth (#663)
- fix(bot): LRU+TTL on duplicate-detection caches — 4 module-level Maps now bounded (#672)
- fix(bot): LRU+TTL on trackNowPlaying state — class wrapper with cleanupGuild() hook (#675, #676)
- fix(bot): cleanup Discord listeners and connections on SIGTERM/SIGINT (#676)
- fix(music): skip/stop controls — compounding fixes verified (#677)
- fix(security): require `guildModuleAccess` middleware on roles + moderation routes (#664)
- fix(security): apiLimiter on 7 backend routes, writeLimiter on mutations (#673)
- fix(security): follow-redirects CVE-2024-45590 bumped via pnpm.overrides (#673)
- fix(security): TruffleHog action SHA-pinned to v3.94.3 (#673)
- test(backend): fix Express 5 integration test breakage (#681)

### Changed
- chore(sonar): exclude bot entry point + event handler glue from coverage measurement

## [2.6.132] - 2026-04-16

### Added
- Intermediate release bundling Phase 3 refactor completion and first wave of memory hygiene

## [2.6.131] - 2026-04-16

- feat(landing): marketing landing page at `/` with hero, feature grid, stats strip, FAQ, footer

## [2.6.130] - 2026-04-15

### Fixed
- Dockerfile.frontend now builds `@lucky/shared` + runs `prisma generate` before frontend build — unblocks main CI `Build & Push Docker Images` and fixes `Cannot find module @lucky/shared/constants` TS error

## [2.6.129] - 2026-04-15

### Fixed
- `/api/artists/suggestions` no longer returns empty 304 — added explicit `Cache-Control: no-cache, no-store, must-revalidate` header so browser refetches fresh suggestions instead of replaying a cached empty response

## [2.6.128] - 2026-04-15

### Fixed
- Autoplay history race: `buildExcludedUrls` now also reads the most-recent URL from the freshly-fetched persistent (Redis) history, closing a race where `queue.history` (in-memory) lagged behind Redis and the just-played track could be re-selected
- Bot leave-then-rejoin replaying the same song: watchdog orphan session recovery now passes `skipCurrentTrack: true` so the rejoin continues with the next queued track instead of restarting the last-playing one
- Preferred Artists: related artists no longer empty — Spotify deprecated `/v1/artists/{id}/related-artists` (403 for new apps); replaced with `/v1/recommendations?seed_artists=<id>` fallback that dedupes recommended track artists
- Preferred Artists detail panel now responsive: inline below grid on small viewports, sticky sidebar on `lg+`
- Preferred Artists batch save: single `PUT /api/artists/preferences/batch` replaces the per-artist PUT fan-out when saving multiple preferences

## [2.6.127] - 2026-04-15

### Changed
- Phase 4 code hygiene: consolidated duplicate Zod schemas (`guildIdParam`, `userIdParam`) into `packages/backend/src/schemas/common.ts`; extracted 17 Discord color constants + grouped API route builders into `@lucky/shared/constants` (subpath-only, no barrel pollution); added `logAndRethrow`/`logAndSwallow` error helpers and replaced 8 empty catch blocks across `lastFmApi` and `spotifyApi` with structured logging

## [2.6.126] - 2026-04-15

### Fixed
- Autoplay genre drift: added genre-family penalty that prevents rap/hip-hop sessions from picking electronic tracks (and other cross-genre drifts). 10 genre families (rap_hiphop, rnb_soul, electronic, rock_metal, pop, latin, country_folk, jazz_classical, world, ambient_chill) — candidates whose family doesn't overlap the current track's family receive -0.6 penalty (strong anchors: rap_hiphop, rock_metal, latin) or -0.3 (weak anchors), effectively dropping them below the selection threshold
- Autoplay Spanish-language drift: hard-rejects Spanish/Latin candidates (-2.0 score) when the last 20 tracks of session history contain no Spanish markers (accents, Spanish stopwords, latin genres) — fixes cases where English/hip-hop sessions picked random Spanish tracks
- Low-popularity + disjoint-genre belt-and-suspenders penalty (-0.4): rejects obscure tracks whose genres don't match session

## [2.6.125] - 2026-04-15

### Changed
- Preferred Artists: default suggestions bumped from 12 → 24 artists; grid layout is now 5 columns (desktop) / 4 (md) / 3 (sm) / 2 (mobile); artist circle images enlarged to 128px

### Fixed
- Backend: pass SPOTIFY_CLIENT_ID/SECRET/REDIRECT_URI/LINK_SECRET env vars to backend service in docker-compose so `/api/artists/suggestions` fallback can use Spotify client-credentials flow

## [2.6.124] - 2026-04-15

### Added
- Preferred Artists page: default suggestions grid (replaces empty search state), click-to-expand related artists (Spotify API), and batch "Save Preferences" button that commits multiple prefer/block selections at once
- Backend `GET /api/artists/suggestions`: returns 12 suggested artists from user's Spotify top artists (if OAuth linked) with fallback to popular artists search

### Fixed
- Sidebar active-link: `/music` no longer activates when navigating to `/music/artists` or other music sub-routes — uses exact match for /music specifically
- Preferred Artists batch save preserves artist metadata from search results so preferences aren't lost when search is cleared before saving
- Docker production image now includes workspace-local `node_modules` for bot and backend workspaces — root cause of v2.6.123 lru-cache ERR_MODULE_NOT_FOUND crash loop

## [2.6.123] - 2026-04-14

### Added
- `POST /api/internal/notify`: homelab-only endpoint for sending Discord notifications from the server (content + embeds, auth via `INTERNAL_API_KEY`)

### Changed
- Phase 1 dedupe: deleted 368 LOC of 95%-duplicate files — `queueStateManager.ts`, `downloadHelpers.ts`, and `errorSanitizer.ts` now have a single canonical location; `errorSanitizer` moved to `@lucky/shared`
- Phase 2 memory hygiene: replaced 4 unbounded module-level Maps with LRU caches — `artistPopularityCache` (max 5000, 24h TTL), `audioFeatureCache` (max 10000, 24h TTL), duplicate-detection caches (max 1000, 1h TTL), and now-playing caches (max 500, 4h TTL); prevents long-running-bot memory growth

### Fixed
- CI: `Deploy to Homelab` workflow converted to manual-dispatch-only (no webhook listener was running on server — was failing silently on every push)

## [2.6.122] - 2026-04-14

### Fixed
- Music controls: Skip and Stop buttons no longer replay the just-skipped track after a 10–20 s silence — four compounding issues addressed in one atomic change
  - Autoplay replenish now respects explicit stop/clear: `handleStop`, `handleClear`, and web Stop/Clear actions set a 30 s per-guild suppression flag that short-circuits `replenishIfAutoplay` so autoplay cannot refill the queue with the just-played track
  - `handlePlayerSkip` now awaits `addTrackToHistory` *before* invoking the autoplay replenish loop, eliminating a race where the recommendation engine read a stale exclusion set and returned the skipped track again
  - Stream-error recovery (`recoverFromStreamExtractionError`) detects when YouTube returns the same track URL or title as the alternative and skips without reinsert, preventing the 10 s "find alternative → it's the same → replay" loop on broken stream URLs
  - Web dashboard Skip no longer uses a fire-and-forget `setTimeout`; publishes state only after `queue.node.skip()` resolves, eliminating stale state visible to the frontend
- `recoverFromStreamExtractionError` now surfaces the `same track alternative` warnLog consistently whether any or all YouTube results match the current track

### Security
- Session secret: `WEBAPP_SESSION_SECRET` is now required — bot refuses to boot with the `'fallback-secret-change-in-production'` fallback (#620)
- OAuth CSRF: Discord OAuth callback now validates a cryptographically random `state` token generated at login (`crypto.randomBytes(32)`) via `crypto.timingSafeEqual`; mismatches are rejected and the token is deleted after a single use (#622)

## [2.6.121] - 2026-04-14

### Added
- Preferred Artists page (`/music/artists`): YouTube Music-style artist picker where users search for artists, view related artists, and mark them as preferred or blocked — preferences persist to Postgres and influence autoplay recommendations
- Autoplay VC blend: when multiple users are in voice, autoplay now blends preferred/blocked artist preferences from all VC members (union of all preferences) instead of only the user who requested the current track
- Preferred artists set via the web UI now sync to the bot's autoplay scoring (previously only bot `/recommendation prefer` command wrote to the scoring engine)

### Fixed
- Stop command: `/stop` and the web player Stop button now clear all queued tracks before deleting the queue — previously stopping mid-session would cause the same track to resume on the next `/play` command

## [2.6.120] - 2026-04-14

### Fixed
- Autoplay: hard-reject ambient/noise content (rain sounds, ocean waves, white noise, ASMR, sleep music, binaural beats, meditation music, spa/yoga music) and DJ mixes/EDM sets (DJ set, festival set, extended club mixes, trance/EDM mixes) — these were slipping through the candidate pipeline despite being unrelated to the session's genre

## [2.6.119] - 2026-04-14

### Added
- Feature toggles: per-guild toggle state now persisted in the database — toggling a feature for a server survives bot restarts and takes priority over Unleash/fallback values; failed toggle updates surface as toast errors in the UI instead of silently discarding the change

### Fixed
- Autoplay genre drift: Spotify `/v1/recommendations` now receives `min_energy`/`max_energy`, `min_valence`/`max_valence`, and `min_danceability`/`max_danceability` constraints derived from the current track's audio features (±0.25 tolerance window) — prevents the algorithm from drifting to electro/EDM tracks when the session is playing reggaeton or forró with similar energy but a different genre profile
- Web music player: player now syncs with the bot's actual state when opening the app mid-playback — bot broadcasts state every 30 s for active queues, SSE writes are wrapped in try/catch to handle client disconnects, and the SSE connection lifecycle correctly ignores stale callbacks after component unmount
- Webapp sidebar: active tab highlighting fixed — `startsWith` was causing both `/music` and `/music/history` to highlight simultaneously; now uses exact match with `path + '/'` prefix fallback
- Track history: removed hardcoded 50-track cap; backend now accepts `offset` param and returns total count, enabling full pagination of the history list
- Server logs: pagination total count now comes from the server's actual log count instead of the current page slice length, fixing page range display
- Twitch notifications: added `GET /api/twitch/status` endpoint and pre-check in the UI — when Twitch API credentials are not configured, a clear banner is shown and the Add button is disabled instead of returning a generic 503

## [2.6.118] - 2026-04-14

### Added
- Music player: second button row with Stop, Clear Queue, and Clear Autoplay buttons — Stop deletes the queue and clears the player embed, Clear Queue removes all queued tracks, Clear Autoplay disables autoplay mode and refreshes the button state

### Fixed
- Autoplay dedup: Spotify returns the same song under different author metadata for different releases (e.g. `"DJ Jesh FSC"` vs `"DJ Jesh FSC, MC Biel"`) — `normalizeTrackKey` now strips comma-separated collaborators and `feat./ft./con./with` suffixes before normalizing, so both variants map to the same dedup key and are no longer queued twice
- `SpotifyAuthService`: extracted `fetchJson<T>` helper to reduce cyclomatic complexity and eliminate duplicated fetch/error-handling boilerplate in `exchangeCodeForToken`

## [2.6.117] - 2026-04-14

### Fixed
- `/queue` command crash: embed field value is now clamped to Discord's 1024-character limit — Spotify track URLs are longer than YouTube URLs so queues with many tracks overflowed the limit and were rejected by `EmbedBuilder.addFields` with "Received one or more errors"
- Queue track titles truncated to 40 chars in the track list to keep lines compact

## [2.6.116] - 2026-04-14

### Fixed
- Replaced built-in `SpotifyExtractor` from `@discord-player/extractor` with the community-maintained `discord-player-spotify` package — the built-in extractor has a confirmed unfixed bug (discord-player#1988) where text searches return 0 results despite valid credentials, causing every `/play` text query to fall back to YouTube

## [2.6.115] - 2026-04-13

### Fixed
- Autoplay dedup: `extractSongCore` no longer clips song names at a ` - ` separator that appears inside a parenthetical — e.g. `Nutshell (MTV Unplugged - HD Video)` now correctly extracts `Nutshell` instead of `Nutshell (MTV Unplugged`
- Autoplay dedup: `noiseTerms.json` adds `unplugged`, `mtv unplugged`, and `hd video` as version variants so parentheticals like `(MTV Unplugged)` and `(HD Video)` are stripped before key normalisation — prevents live/unplugged variants of a track from appearing as separate recommendations
- Play command: duplicate "Now Playing" embed eliminated — `/play` now pre-registers its deferred reply message so the `playerStart` handler edits it to the "Now Playing" embed instead of sending a second message

## [2.6.114] - 2026-04-13

### Added
- Autoplay: Spotify `/v1/recommendations` API integrated as the first candidate source — when the user has a linked Spotify account, the bot seeds the endpoint with up to 5 Spotify track IDs from the current queue, fetches 15 musically similar recommendations, then searches discord-player for each result. Spotify recommendation candidates receive a +0.3 score boost over standard seed-based candidates, so musically coherent picks reliably surface ahead of YouTube text-search results.

## [2.6.113] - 2026-04-13

### Fixed
- Autoplay dedup: fuzzy title matching via Levenshtein similarity (threshold 0.82) wired into `isDuplicateCandidate` — misspellings and minor title variants (e.g. "Sirens" vs "Syrens") are now caught as duplicates instead of slipping through exact-key checks
- Autoplay dedup: history window expanded from 100 to 150 tracks, reducing the chance of recently-played songs re-entering the candidate pool

## [2.6.112] - 2026-04-13

### Fixed
- Autoplay: candidates with `durationMS > 15 minutes` are now hard-rejected (`-Infinity` score) — 7-hour looped YouTube uploads no longer slip through the previous `-0.2` penalty
- Autoplay dedup: `(Tributo ao X)`, `[Tributo...]`, `(Homenagem a X)`, and `(HH:MM:SS)` duration annotations stripped from titles before key normalisation — tribute/fan-annotated versions of now-playing track now correctly deduplicated
- Autoplay quality: tracks whose resolved title contains `legendado`, `traduzido`, `tradução`, or `legendas` receive a `-0.4` "low quality upload" penalty, discouraging YouTube fan-upload junk even when Spotify fallback fires
- Autoplay source: Spotify score boost raised from `+0.15` to `+0.4` so Spotify candidates decisively beat YouTube fallbacks
- `noiseTerms.json`: added `legendas` to `bareTitleNoise`

## [2.6.111] - 2026-04-13

### Fixed
- Crash on startup: `import noiseTerms from './noiseTerms.json'` was missing the `with { type: 'json' }` import attribute required by Node.js 22 ESM — bot crashed immediately on every start

## [2.6.110] - 2026-04-13

### Fixed
- Autoplay session coherence: Last.fm candidates no longer receive the +0.15 session novelty boost, preventing off-genre tracks from the user's global listening history (e.g. Kanye West during a FNAF session) from outscoring on-session seed-based candidates
- Autoplay session drift: `getSessionOriginTrack()` finds the oldest user-added (non-autoplay) track in queue history and keeps it permanently in the seed pool — the original song that started the session always anchors recommendations even after many songs have played
- Autoplay diagnostics: `searchSeedCandidates` now logs `spotifyQuery` when Spotify returns 0 results and includes both `spotifyQuery` and `fallbackQuery` in the fallback warn log, making it diagnosable in production

## [2.6.109] - 2026-04-13

### Fixed
- Autoplay dedup: bare "Tradução" / "traduzido" in titles now stripped before key normalization, so "YE - FATHER Tradução" no longer bypasses the dedup check against "YE - FATHER"
- Autoplay: `purgeDuplicatesOfCurrentTrack()` runs at each replenish cycle start and removes any upcoming-queue entries that duplicate the now-playing track, eliminating stale duplicates that were added before the current song started
- Autoplay diversity: `LASTFM_SCORE_BOOST` reduced from 0.1 to 0.0 so Last.fm novelty candidates no longer outscore seed-based candidates — prevents unrelated-genre tracks from being injected into an otherwise coherent session

## [2.6.108] - 2026-04-13

### Fixed
- Last.fm seed tracks crashed silently with `TypeError: Cannot read properties of undefined (reading 'toLowerCase')` because `user.getrecenttracks` and `user.getlovedtracks` return `artist: { '#text': '...' }` instead of `{ name: '...' }`. Code now reads `#text` first, falling back to `name`. This was disabling all Last.fm-based autoplay diversity, causing the same songs to repeat
- `/play`, `/playnow`, `/playtop`: primary Spotify error is now logged (was swallowed), making diagnosis possible
- `executePlayAtTop` (`/playnow`, `/playtop`): added Spotify → YouTube → SoundCloud fallback chain — previously had no fallback and would show an error embed if Spotify failed

## [2.6.107] - 2026-04-13

### Fixed
- Autoplay: query modifiers (`similar`, `like`, `playlist`, `mix`) were appended to the Spotify search query on every non-first replenish cycle — Spotify treats these as literal terms and returns 0 results, causing silent fallback to YouTube. Spotify query now always uses the clean base query; modifiers are only sent to YouTube/AUTO engines
- Autoplay dedup: cover variant parentheticals `(Cover - ...)`, `(Cover by X)` etc. were not stripped before `coreKey` computation because the old pattern only matched the exact strings `(cover)` and `(cover version)`. Pattern broadened to `(cover[^)]*)` / `[cover[^\]]*]`; `cover` added to `HYPHENATED_VERSION_SUFFIXES` so `"Song - Cover"` hyphenated titles are also normalized

## [2.6.106] - 2026-04-13

### Fixed
- Autoplay diversity: studio recordings now preferred over acoustic/live/cover variants via a -0.2 score penalty on version-variant titles
- Autoplay diversity: current playing track's artist now counts toward the per-artist cap so at most one more track from the same artist is queued per replenish cycle
- Autoplay diversity: selected tracks are interleaved round-robin by artist before insertion, preventing consecutive tracks from the same artist

## [2.6.105] - 2026-04-13

### Fixed
- Autoplay: cover-channel seeds (e.g. "ANATOMIA - Eu sei que é você (Acústico ao vivo)" by "Carlo Gatto") now extract the real artist from the title's left side via `extractTitleArtistFromSong`, yielding a clean Spotify query instead of falling back to the YouTube channel name
- Autoplay dedup: Brazilian/Portuguese acoustic parentheticals `(Acústico...)` and `[Acústico...]` are now stripped from titles before normalization, so studio and acoustic versions of the same song share a dedup key and only one is queued

## [2.6.104] - 2026-04-13

### Fixed
- Autoplay: when the YouTube channel name equals the artist name (e.g. `"ANATOMIA - ao pressão (Visualizer)"` by author `"ANATOMIA"`), the Spotify query was previously assembled as `"ao pressão ANATOMIA"` (flipped), causing Spotify search to fail and fall back to YouTube. The Spotify engine now receives the cleaned title directly (`"ANATOMIA - ao pressão"`) which Spotify natively parses as `"Artist - Song"`, restoring correct Spotify-first playback for artist-named channels

## [2.6.103] - 2026-04-13

### Changed
- Autoplay: Spotify engine now receives a clean `"Song Artist"` query (extracted via `extractSongCore`) instead of the raw title which could duplicate the artist name (e.g. `"Beyoncé - Halo Beyoncé"` → `"Halo Beyoncé"`), significantly improving Spotify hit rate
- Autoplay: Spotify-sourced candidates now receive a consistent +0.15 score boost and are exempt from the same-source penalty, ensuring Spotify tracks are preferred over equivalent YouTube tracks when available

## [2.6.102] - 2026-04-13

### Fixed
- Autoplay dedup: same-song variants selected within a single replenish cycle (e.g. "Beyoncé - Halo" and "Halo - Beyoncé (Lyrics)") now correctly deduplicated via extractSongCore key in selectDiverseCandidates and addSelectedTracks
- Autoplay dedup: Brazilian/Portuguese version qualifiers ("Versão Forró", "Ao Vivo", "Forró") now stripped from track titles before normalization, preventing different versions of the same song from both being queued

## [2.6.101] - 2026-04-13

### Fixed

- Autoplay dedup now correctly identifies the same song across YouTube title format variants (e.g. "Beyoncé - Halo (Tradução/Legendado)", "Halo - Beyoncé (Lyrics)", "Beyoncé - Halo Lyrics #music") — Brazilian noise patterns strip Tradução, Legendado, Clipe Oficial, hashtags, and bare Lyrics; `extractSongCore` extracts the song portion from artist-prefixed or inverted titles using the author field to disambiguate

## [2.6.100] - 2026-04-13

### Added

- Spotify batch audio features: batch-fetch up to 100 track audio features in one API call and score candidates by energy/valence delta against the current track
- Artist popularity weighting: discover mode boosts low-popularity artists (≤40), popular mode boosts high-popularity artists (≥70)
- Album cohesion scoring: same-artist candidates with shared title tokens get a +0.12 bonus, otherwise take a −0.35 same-artist penalty
- Multi-user VC blend: contribution weights balance autoplay picks proportionally across all VC members' listening history

### Fixed

- `enrichWithAudioFeatures` no longer throws `TypeError` when Spotify token mock returns undefined
- Album cohesion threshold corrected from unreachable `> 0.4` to `> 0`
- Removed redundant `getTrackAudioFeatures` call per replenish cycle

## [2.6.99] - 2026-04-13

### Fixed

- Spotify-first provider: SpotifyExtractor registered before YouTube so text searches resolve via Spotify first
- Queue Error on bridge exhaustion: `Bridge exhausted` now triggers stream recovery (skip + Discord notification) instead of raw error embed
- Extractor registration: null return from `player.extractors.register()` now logs a warning instead of silently succeeding

## [2.6.98] - 2026-04-13

### Fixed

- Autoplay same-song repetition: fan-upload noise patterns strip decorators (`[K-POP IN PUBLIC]`, Korean/CJK parentheticals, `[Fancam]`, `[MPD*]`, `M/V`) from dedup keys so the same track with different YouTube titles deduplicates correctly
- Autoplay artist blocking removed: only song-level dedup remains — artists are no longer penalised for playing consecutive tracks

## [2.6.97] - 2026-04-13

### Added

- Intelligent autoplay signals: skip and completion tracking, loved tracks, artist frequency scoring, session mood detection, audio feature matching via Spotify API

## [2.6.93] - 2026-04-12

### Added

- Multi-user voice channel taste blend: `consumeBlendedSeedSlice` distributes seeds across all VC members, blend status shown in autoplay display

## [2.6.92] - 2026-04-12

### Added

- Autoplay artist preferences: `/autoplay artist prefer/block` — blocked artists score -∞, preferred artists score +0.3

## [2.6.91] - 2026-04-12

### Added

- Autoplay genre/mood filters: `/autoplay genre` fetches top tracks via Last.fm tag API, `autoplayGenres[]` stored per guild

## [2.6.90] - 2026-04-12

### Fixed

- Autoplay same-song dedup: normalized candidate keys, title-only dedup, regex version suffix detection for broader coverage

## [2.6.89] - 2026-04-12

### Fixed

- Autoplay full session history exclusion: 100-track lookback window, broader version suffix detection
- Autoplay: history dedup extended to 100 tracks, query variation added, `getSimilar` seeding diversified
- Autoplay subcommands added: queue reason display, replenish serialised per guild

## [2.6.88] - 2026-04-11

### Fixed

- Spotify OAuth account linking: SpotifyLink model, SpotifyLinkService, backend routes, `/spotify` command, frontend page

## [2.6.87] - 2026-04-11

### Fixed

- Autoplay repeats: per-guild mutex serializes concurrent replenish calls so race conditions no longer allow the same track to be selected twice
- Autoplay repeats: tracks added to queue are immediately written to Redis history so the next replenish call excludes them
- Autoplay: history lookback increased from 20 to 50 entries (~3h session coverage)

## [2.6.86] - 2026-04-11

### Fixed

- Autoplay dedup: YouTube video ID extracted from URL so www/youtu.be/short URLs all match the same exclusion
- Finished track now passed to replenishQueue so just-played song is excluded even when currentTrack already advanced
- CI: SonarCloud reverted to self-contained coverage (artifact sharing between concurrent workflows was causing 0%% coverage)

## [2.6.84] - 2026-04-11

### Fixed

- Provider priority: Spotify → YouTube → SoundCloud; no more SoundCloud-first resolution
- Duplicate Now Playing message eliminated — interaction reply is addedToQueue only
- Autoplay dedup: hyphenated version suffixes stripped (– Remaster, - Live, - Official Audio)
- /stop no longer triggers watchdog reconnect (intentional-stop window extended)
- Manual voice kick detected via voiceStateUpdate, marked intentional
- /skip last song no longer triggers reconnect via emptyQueue event
- Queue embed empty field guard prevents Discord API rejection

## [2.6.82] - 2026-04-10

### Fixed

- **Player recovery error logging** — catch blocks in stream recovery, bridge exhaustion, and Last.fm handlers now emit `debugLog`/`warnLog` instead of silently swallowing errors. Completes Phase 3 of the reliability audit.

## [2.6.81] - 2026-04-10

### Fixed

- **Player retry logging** — retry failures now emit `warnLog` with track title and guild ID instead of being silently swallowed.
- **Shared `QueueMetadata` type** — created `packages/bot/src/types/QueueMetadata.ts`; replaced 6+ scattered `IQueueMetadata` interfaces across `errorHandlers`, `trackHandlers`, `trackNowPlaying`, and `queueManipulation` with a single typed import.
- **Bridge fallback hardening** — unhealthy SoundCloud results are now skipped before they reach the extractor, reducing silent failures.

## [2.6.80] - 2026-04-10

### Fixed

- **Extractor errors now visible** — `DefaultExtractors.loadMulti()` and `initPlayDlAndRegisterYoutubei()` were `void`-called, silently swallowing load errors. Errors now surface via `errorLog`.
- **Dynamic Node.js path for yt-dlp** — replaced hardcoded `/usr/local/bin/node` with `process.execPath` so the correct runtime is detected on all deployments.
- **Stream race condition** — added `settled` guard in `streamViaYtDlp` so `close` firing before `data` cannot double-settle the promise.
- **YouTube recovery timeout** — `queue.player.search()` in stream recovery now has a 10s `Promise.race` timeout; a hung YouTube API no longer blocks the player indefinitely.

## [2.6.79] - 2026-04-10

### Fixed

- **Silent stream failures** — when `playerError` fires and all recovery paths are exhausted, the bot now sends an error embed to the guild text channel: "⚠️ Could not play track — [title] could not be streamed from any source." Previously nothing was shown.
- **yt-dlp stderr captured** — the first line of yt-dlp stderr (e.g. "Video unavailable in your country") is now included in the rejection message and visible in logs.
- **Bridge exhaustion logs** — added `cleanedTitle`, `url`, and `stages[]` array to `Bridge: all stages exhausted` error entries.

## [2.6.78] - 2026-04-10

### Fixed

- **Silent audio playback (critical)** — two root causes found and fixed:
  1. `streamViaYtDlp` consumed the first chunk from yt-dlp's stdout (the WebM EBML header `1a 45 df a3`) via `once('data')` and discarded it. discord-player/ffmpeg received a headerless stream and could not decode the codec, resulting in silence. Fixed with a `PassThrough` that re-injects the first chunk before piping the remainder.
  2. yt-dlp spawned without a JavaScript runtime (`node: unavailable`). Added `--js-runtimes node:/usr/local/bin/node` so YouTube extraction uses the full JS extractor and all audio formats are available.

## [2.6.77] - 2026-04-10

### Fixed

- **Duplicate "Now Playing" message** — `/play` no longer sends two separate "Now Playing" embeds when the track starts immediately. The interaction reply is now registered as the guild's now-playing display; the `playerStart` handler edits it (refreshing buttons) instead of posting a second message.

## [2.6.76] - 2026-04-10

### Fixed

- **`markAsAutoplayTrack`** — no longer throws when discord-player seals `metadata` as non-configurable; detects the descriptor and mutates the returned object directly instead of calling `Object.defineProperty`.
- **Last.fm 403 Sentry noise** — expired session key errors (403 "Invalid session key") downgraded from `errorLog` (Sentry) to `warnLog`. Was firing after every track play when Last.fm needs re-auth.
- **SoundCloud `?in=` playlist context** — `normalizeSoundCloudUrl` strips the `?in=<playlist>` query param before the extractor receives the URL, fixing `NoResultError` on valid SoundCloud track URLs shared from a playlist.

## [2.6.75] - 2026-04-10

### Fixed

- **`/play` search reliability** — default text search now uses `AUTO_SEARCH` (picks best available extractor) instead of requiring Spotify API to succeed first. Fixes "not playing" for songs where Spotify search was failing.
- **Search fallback chain** — restored full fallback (primary → YouTube → AUTO) for all providers including explicit `provider:spotify`. A fallback source is always better than an error. Fallback attempts are now logged at WARN level.
- **Bridge failures visible** — yt-dlp stream failures now appear in production logs (escalated from DEBUG to WARN).

## [2.6.74] - 2026-04-10

### Fixed

- **`/play provider:spotify`** — explicit provider choice is now respected; bot no longer silently falls back to YouTube when the user specified a provider. Fallback only applies when no provider is given.
- **Stream recovery** — `playerError` handler now correctly recovers from `NoResultError: Could not extract stream` by inserting the YouTube alternative at the front of the queue and skipping the failing track, instead of re-playing the same failing track.

## [2.6.73] - 2026-04-10

### Added

- **`/history [page]`** — paginated view of recently played tracks; shows title, artist, duration, relative Discord timestamp, and 🤖 tag for autoplay-queued tracks. Backed by existing `trackHistoryService` (Redis ring buffer, 100 tracks, 7-day TTL).

## [2.6.72] - 2026-04-10

### Added

- **`/djrole set <role>`** — restrict all music commands to users with a designated DJ role; server admins (ManageGuild) always bypass the check
- **`/djrole clear`** — remove the DJ role restriction
- **`/djrole show`** — display the currently configured DJ role
- **`/voteskip`** — democratic skip: cast a vote to skip the current track; skips automatically when the threshold (default 50%) of eligible voice members vote. Threshold is configurable via `GuildSettings.voteSkipThreshold`. Vote state clears on track change.
- **`/settings music idle-timeout <minutes>`** — configure how long (0–60 min, 0 = disabled) the bot waits in an empty voice channel before automatically disconnecting. Integrates with `MusicWatchdogService.markIntentionalStop` to prevent watchdog reconnect.

### Fixed

- **SoundCloud bridge matching (Sentry LUCKY-26/2P)** — Brazilian funk and tracks with compound DJ names (e.g. "DogDog" vs "Dog Dog" on SoundCloud) now match correctly. Changes:
  - Token match changed from 100% (`every`) to 75% threshold, tolerating accent stripping and compound-word splits
  - Duration tolerance relaxed from 15 s to 30 s
  - `normalizeForMatch` regex uses literal space instead of `\s` (avoids Unicode edge cases)
  - New 3rd fallback stage: strips content from first `(` in the cleaned title and retries SoundCloud search (e.g. "Bohemian Rhapsody (Official Music Live Session)" → "Bohemian Rhapsody")

## [2.6.71] - 2026-04-10

### Added

- **`/playtop <query>`** — queue a track at the front (plays next after current)
- **`/playskip <query>`** — queue a track at the front and immediately skip the current track
- **`/skipto <position>`** — skip all tracks before the given queue position
- **`/seek <time>`** — seek to a position in the current track (`mm:ss` or raw seconds)
- **`/replay`** — restart the current track from the beginning
- **`/leavecleanup`** — remove all queued tracks requested by users who have left the voice channel
- **`/nowplaying`** — alias for `/songinfo`; shows current track with rich embed
- **`/effects bassboost <0-5>`** — apply bass boost via FFmpeg filter (levels map to `bassboost_low` → `bassboost_high`)
- **`/effects nightcore`** — apply nightcore (speed + pitch up) FFmpeg filter
- **`/effects reset`** — remove all active audio effects
- **`/volume`** range extended to 1–200 (was 1–100)
- **`/pause`** now toggles (pauses if playing, resumes if paused); `/resume` removed
- **`/play`** optional `provider` parameter: `spotify` (default) | `youtube` | `soundcloud`
- **`/purge <amount> [user] [contains]`** — bulk delete 1–100 messages; optional user and content filters
- **`/lockdown [reason]`** — toggle `SendMessages` permission for `@everyone` in the current channel
- **`/slowmode <seconds>`** — set channel slowmode (0 = off, max 21600s / 6h)
- **`/autorole add <role> [delay_minutes]`** — assign a role to all new members on join, with optional delay up to 1440 minutes
- **`/autorole remove <role>`** — remove a configured autorole
- **`/autorole list`** — display all configured autoroles for the guild
- **`/giveaway start <duration> <prize> [winners]`** — start a giveaway with 🎉 button entry; duration in `1h`/`30m`/`2d` format
- **`/giveaway end <message_id>`** — end a giveaway early and pick winners
- **`/giveaway reroll <message_id>`** — reroll winners for a completed giveaway
- **Autoplay default ON** — guilds with no stored preference now default to autoplay enabled on new queues
- **Cross-session autoplay deduplication** — `replenishQueue` fetches the last 20 played tracks from persistent history and excludes them from autoplay candidates, preventing recently-played songs from cycling back cross-session

## [2.6.70] - 2026-04-10

### Fixed

- **Autoplay metadata write crash (Sentry LUCKY-2K)** (`packages/bot/src/utils/music/queueManipulation.ts`): `markAsAutoplayTrack` was directly assigning to `track.metadata`, which is a getter-only property on discord-player Track objects. This threw `TypeError: Cannot set property metadata of [object Object] which has only a getter` on every autoplay replenishment call (9 Sentry events in 24h, silently breaking autoplay since v2.6.65). Fixed by replacing direct assignment with `Object.defineProperty(..., { writable: true, configurable: true })`.
- **Source priority ordering**: stream bridge (`playerFactory.ts`) now tries direct YouTube streaming first, falling back to SoundCloud search. Search engine order in autoplay replenishment and Last.fm queries changed from `[SPOTIFY_SEARCH, AUTO, YOUTUBE_SEARCH]` to `[SPOTIFY_SEARCH, YOUTUBE_SEARCH, AUTO]`. `/play` fallback chain now goes Spotify → YouTube → AUTO instead of Spotify → AUTO.

## [2.6.69] - 2026-04-10

### Fixed

- **`/autoplay` 5-10s lag** (`packages/bot/src/functions/music/commands/autoplay.ts`): added `deferReply()` before the DB calls — Discord was timing out waiting for the initial acknowledgement, causing the "Lucky is thinking…" spinner to persist for 5-10 seconds or fail entirely.
- **Music buttons "This interaction failed"** (`packages/bot/src/handlers/musicButtonHandler.ts`): `deferUpdate()` is now called as the very first operation before any checks or queue resolution, guaranteeing the 3-second acknowledgement window is always met. Error responses (not in voice, no queue) use `followUp({ ephemeral: true })` since the interaction is already deferred.
- **`/play` slow reply** (`packages/bot/src/functions/music/commands/play/index.ts`): `applyStoredAutoplayPreference` (Prisma) and `blendAutoplayTracks` (Spotify API) were blocking the "Now Playing" embed. Both now run fire-and-forget after `interactionReply` — users see the response immediately, queue population continues in background.
- **Autoplay repeated songs** (`packages/bot/src/utils/music/searchQueryCleaner.ts`, `packages/bot/src/utils/music/queueManipulation.ts`): `normalizeTrackKey` now uses `cleanTitle`/`cleanAuthor` before hashing, stripping version suffixes so "(Live)", "(Acoustic)", "(Cover)", "(Remix)", "(Instrumental)", etc. are treated as the same song for deduplication. Added 17 new version-variant noise patterns to `NOISE_PATTERNS`.

### Changed

- **Autoplay default ON**: guilds without a stored autoplay preference now default to autoplay enabled on new queues — no more manual `/autoplay` needed on first use.

## [2.6.68] - 2026-04-10

### Fixed

- **Button interaction timeout** (`packages/bot/src/handlers/musicButtonHandler.ts`): `deferUpdate()` is now called centrally after the voice-channel and queue guards, extending the acknowledgement window to 15 minutes for all button handlers. Handlers that update the message use `editReply()` instead of `update()`, and the loop-mode ephemeral reply uses `followUp()`. This prevents "This interaction failed" when Discord's 3-second acknowledgement window expires before the handler returns.
- **Leaderboard pagination buttons silently failing** (`packages/bot/src/handlers/interactionHandler.ts`): `leaderboard_page_*` buttons were not matched by the music-button routing predicate and fell through to `reactionRolesService`, which sent no response. Added `leaderboard_page` to the routing check so pagination buttons are handled by `handleMusicButtonInteraction`.
- **Bot reconnecting and resuming after `/stop` and `/leave`**: `connectionDestroyed` and `disconnect` lifecycle events both called `musicWatchdogService.checkAndRecover()`, which rejoined the voice channel and triggered a session restore. Added `MusicWatchdogService.markIntentionalStop(guildId)` — sets a 5-second flag that short-circuits recovery in `checkAndRecover()`. `/stop` and `/leave` call it immediately before `queue.delete()`.

## [2.6.67] - 2026-04-10

### Fixed

- **YouTube extractor registration** (`packages/bot/src/handlers/player/playerFactory.ts`): `discord-player-youtubei@3.0.0-beta.4` renamed the extractor class from `YoutubeiExtractor` to `YoutubeExtractor` and removed `streamOptions.useClient` / `generateWithPoToken` from the registration options. The old import resolved to `undefined`, causing every bot startup to silently skip YouTube extractor registration and log "YouTube extractor unavailable." All YouTube-backed tracks then fell through to the SoundCloud extractor, which cannot stream tracks unavailable on SoundCloud (e.g. anime openings, niche indie tracks), producing `NoResultError: Could not extract stream for this track` (Sentry LUCKY-2J). Fix: resolve the export by name with a v2 fallback (`YoutubeExtractor ?? YoutubeiExtractor`), drop the removed options, and guard explicitly when neither export is present.

## [2.6.66] - 2026-04-09

### Added

- **`buildCommandTrackEmbed` helper** (`packages/bot/src/utils/general/responseEmbeds/buildTrackEmbed.ts`): combines `trackToData + buildTrackEmbed + setAuthor` into a single call. Used by `pause`, `resume`, and `skip` commands to display a rich track embed with a custom status label (e.g. "⏸️ Paused", "▶️ Resumed", "⏭️ Song skipped") as the embed author.
- **Shared embed builder utilities** (`packages/bot/src/utils/general/responseEmbeds/`): `buildTrackEmbed`, `buildUserProfileEmbed`, `buildListPageEmbed`, `buildPlatformAttribEmbed` — reusable embed constructors shared across commands. Embed functions in `embeds.ts` unified to `createSuccessEmbed`, `createErrorEmbed`, `createInfoEmbed`, `createWarningEmbed`.

### Changed

- **`/pause`, `/resume`, `/skip` commands**: show a rich track embed (title, thumbnail, duration, platform badge, requester footer) instead of a plain text success message when a track is active.
- **`/songinfo` command**: migrated to `buildTrackEmbed` + `trackToData`, removing the legacy inline embed builder.
- **`/level leaderboard`**: results are now paginated (5 entries per page) with prev/next buttons, preventing Discord embed field truncation for guilds with many members. Fetches up to 50 entries via `levelService.getLeaderboard(guildId, 50)`.
- **Queue embed** (`/queue` command): rebuilt with `createQueueEmbed` — structured sections for now-playing, upcoming tracks, queue stats, and music controls, all consistent with shared embed patterns.
- **Engagement commands** (`/starboard`, `/lastfm`): migrated to shared embed builders (`buildListPageEmbed`, `buildPlatformAttribEmbed`, `createSuccessEmbed/createErrorEmbed/createInfoEmbed`).
- **Autoplay embed** (`/play` now-playing): added `.setTimestamp()` to embed builder for consistent timestamp display. Error handler for the `play` command now uses `createErrorEmbed`.

## [2.6.65] - 2026-04-09

### Added

- **resilient `/play` stream bridge**: `playerFactory` now uses a 3-stage fallback (`createResilientStream`) — SoundCloud with cleaned `title + author`, SoundCloud with title only, then direct `playdl.stream(track.url)` against the source URL. Spam-uploader channels (Best Songs, NCS, etc.) skip SoundCloud stages entirely. Every stage emits `debugLog` so bridge failures surface in Sentry with full context. Fixes the silent playback failure for kpop, niche, and indie tracks where the previous single-point SoundCloud lookup returned nothing and emitted `NoResultError` after the "Now Playing" embed had already been sent.
- **`searchQueryCleaner` utility** (`packages/bot/src/utils/music/searchQueryCleaner.ts`): shared `cleanTitle`, `cleanAuthor`, `cleanSearchQuery`, and `isSpamChannel` helpers. Expanded `NOISE_PATTERNS` now cover `[Download]`, `(Official)`, `(Music Video)`, `(HD)`, `(4K)`, `(Remastered YYYY)`, `(Extended Mix)`, pipe separators, empty bracket pairs, and VEVO suffixes. `queueManipulation.ts` imports from the shared cleaner instead of maintaining its own local copy.
- **upgraded now-playing embed** (`buildPlayResponseEmbed`): three response kinds — `nowPlaying`, `addedToQueue`, `playlistQueued` — chosen automatically based on queue state. Detects source platform (Spotify / YouTube / SoundCloud / Apple Music / Vimeo) via `track.source` or URL sniffing and applies the platform's brand color. Shows track thumbnail, clickable title, author, duration, source label, queue position (for `addedToQueue`), and requester tag + avatar in the footer. Playlist responses show playlist title + track count.

### Fixed

- **`/play` queue position display**: `queuePosition` now reflects the track's actual final slot in the queue (found by id) rather than the snapshot queue length, which was wrong when `moveUserTrackToPriority` or `blendAutoplayTracks` had already reordered tracks.
- **SoundCloud match predicate**: `findMatchingSoundCloudResult` now requires all non-empty tokens of the cleaned query to be present in the candidate string (token-based AND), preventing short result names from falsely matching longer queries via substring inclusion.
- **playlist embed URL**: the `playlistQueued` embed branch now sets `embed.setURL(playlist.url)` only when a playlist URL exists, and no longer falls through to `track.url`.

## [2.6.64] - 2026-04-07

### Added

- **scheduled weekly mod digest**: `/digest schedule <channel>` now persists a weekly automated digest configuration in Redis and posts a sample digest immediately so moderators can confirm the channel works. A new in-process scheduler ticks every hour, picks up due guilds, and delivers the digest via the same shared embed builder used by `/digest view`. `/digest unschedule` removes the schedule. The scheduler is single-flight (overlapping ticks short-circuit), isolates per-guild errors so one bad guild can't break the loop, validates `MOD_DIGEST_TICK_INTERVAL_MS` and `MOD_DIGEST_PERIOD_DAYS` env vars, and starts independently of the rest of the ready handler so an unrelated upstream failure can't suppress weekly digests.

### Changed

- **`/digest view` accuracy**: switched the view subcommand from a 500-row recent-cases truncation to a date-bounded `getCasesSince(cutoff)` query that matches the scheduler. The 7d/30d/90d period now returns exactly the cases inside the window regardless of how many cases the guild has. Backed by a new `moderation_cases(guildId, createdAt)` composite index so the query is index-served.

## [2.6.63] - 2026-04-07

### Added

- **named music sessions**: `/session save|restore|list|delete <name>` lets each guild keep up to 10 named queue snapshots in Redis (30-day TTL) alongside the existing auto-snapshot system. Restore and delete subcommands expose autocomplete so saved session names are one keystroke away.
- **cross-module dashboard overview**: the frontend overview page now renders Recent Music, Level Leaderboard, and Starboard Highlights sections gated by RBAC module access, turning the dashboard into a real guild command center instead of a moderation-only summary.

### Fixed

- **production YouTube playback**: the YoutubeiExtractor silently failed in production because the `youtube-dl-exec` transitive dependency was missing from the bot package after an upstream bump. It is now an explicit dependency and the extractor failure no longer reaches users as `NoResultError: Could not extract stream for this track`.
- **command availability hardening**: command bootstrap no longer depends on eager Prisma initialization from `moderationSettings`, so slash commands such as `/version` and `/autoplay` stay available even when unrelated shared service modules would otherwise fail during import.
- **version command accuracy**: `/version` now prefers the runtime package version (`npm_package_version`) and falls back to the root `package.json`, avoiding stale `packages/bot/package.json` version output after releases.

### Changed

- **Spotify-first search priority**: `/play` and autoplay seed searches now try `SPOTIFY_SEARCH` before falling back to `AUTO` and `YOUTUBE_SEARCH`, so a query for a song title matches the actual track instead of an hour-long YouTube compilation with a similar name. URL inputs still bypass this and use `AUTO` directly.
- **autoplay recommendation quality**: seed queries are now cleaned of YouTube noise (`(Official Video)`, `- Topic`, `ft.`, etc.), results longer than 10 minutes are filtered out, results over 7 minutes are score-penalized, and an artist-level broad fallback runs when the seed search returns no viable candidates. Scoring also widens the "similar energy" duration window and keeps a small bonus in the near range.
- **frontend shell/sidebar foundation**: strengthened the Lucky sidebar into a clearer guild command center with a more prominent active guild block, explicit readiness state, stronger nav grouping, and fuller active-route treatment while keeping route structure unchanged.
- **autoplay diversity tuning**: autoplay recommendation scoring now penalizes same-source tracks more strongly, helping the queue favor varied sources without changing the existing hard caps that prevent refill starvation.
- **presence rotation interval**: added `BOT_PRESENCE_ROTATION_INTERVAL_MS` so non-music Discord presence updates can be slowed down or sped up without changing code, while clamping unsafe low values.
- **presence activity templates**: restored `BOT_PRESENCE_ACTIVITIES` support for tokenized rotation entries, fallback text, and Discord-safe rendering limits while preserving the existing interval behavior.

## [2.6.62] - 2026-04-04

### Fixed

- **play command Sentry noise reduction**: `/play` now treats `DiscordAPIError[10062]` (`Unknown interaction`) as an interaction-expired path before logging command failures, and safely exits when `deferReply` already expired. This prevents recurring false-positive production error reports for already-handled interaction expiry events.

### Changed

- **Criativaria `/serversetup` maintainability**: extracted the Criativaria setup execution into dedicated helper modules and focused tests so the command behavior remains stable while the management setup flow becomes easier to maintain and extend.

## [2.6.61] - 2026-04-03

### Fixed

- **external Last.fm scrobbler**: Invalid Last.fm sessions (`error: 9`, "Invalid session key") are now auto-unlinked per user when detected during `updateNowPlaying`/`scrobble`, preventing repeated log/error spam from stale credentials.
- **Last.fm unlink resilience**: unlink operations now treat Prisma `P2025` (already absent link) as a successful cleanup path, preventing repeated error spam when invalid-session cleanup races or records are already removed.
- **external Last.fm scrobbler fallback control**: per-user scrobbling now disables environment session-key fallback (`LASTFM_SESSION_KEY`) when resolving member keys, preventing repeated cleanup loops for users without valid linked sessions.
- **voice connection hardening (`/play`)**: `player.play` now receives `nodeOptions.connectionTimeout` from environment config, and watchdog recovery performs one additional rejoin wait cycle before failing.

### Changed

- **music connection defaults**: `PLAYER_CONNECTION_TIMEOUT` default increased from `5000` to `15000` ms, and production compose now injects `PLAYER_CONNECTION_TIMEOUT` plus `MUSIC_WATCHDOG_RECOVERY_WAIT_MS` explicitly for deterministic runtime behavior.

## [2.6.60] - 2026-04-01

### Fixed

- **play command**: Validation (guild context and voice channel) now runs before `deferReply`. Errors reply ephemerally via `interaction.reply` so the user sees the message privately without a public "bot is thinking" indicator.
- **guildconfig command**: Same validation-before-defer fix — guild-only guard now replies ephemerally before deferring.
- **embed converter**: Removed hardcoded Portuguese strings (`"erro"`, `"Erro"`, `"Informação"`) from `interactionReply.ts`; error/info embed detection is now language-agnostic.
- **command loader**: De-duplicate when a flat file (e.g. `play.ts`) and a subdirectory index (e.g. `play/index.ts`) both exist — flat file takes precedence, preventing the same command loading twice.

### Changed

- **version command**: Read bot version from `process.env.npm_package_version` at startup instead of streaming `package.json` at runtime — eliminates the file I/O on every `/version` invocation.

### Added

- **`GET /api/health/version`**: New endpoint returning `{ commitSha, version }` from Docker build args and `npm_package_version`. Enables the deploy pipeline to verify the exact commit SHA went live before marking the deploy successful.

### CI/Infrastructure

- **deploy pipeline**: Wait for `docker-publish` to complete before firing the homelab webhook. Fail closed when no docker-publish run is found for the commit SHA (opt-out via `FORCE_UNVERIFIED_DEPLOY=true`).
- **deploy pipeline**: New *Validate deployed version* step polls `/api/health/version` until the deployed `commitSha` matches `github.sha` before proceeding to OAuth smoke checks — eliminates false-positive green deploys against stale images.
- **docker build**: `COMMIT_SHA` build arg injected in `docker-publish.yml` and set as `ENV` in the backend stage of the Dockerfile.
