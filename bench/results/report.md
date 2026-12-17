### backlog

| Run | Hidden | Own tests | Cost | Turns | Time | Output | Cache read | Cache write | Diff | Ended |
| :- | :- | :- | :- | :- | :- | :- | :- | :- | :- | :- |
| bare 1 | 52/52 | 45/45 | $0.88 | 7 | 204 s | 23k | 262k | 46k | 16 files, +668 −64 | on its own |
| bare 2 | 52/52 | 46/46 | $0.88 | 6 | 211 s | 23k | 193k | 48k | 13 files, +628 −53 | on its own |
| hint 1 | 52/52 | 38/38 | $1.31 | 15 | 289 s | 38k | 298k | 62k | 17 files, +594 −59 | on its own |
| cruise 1 | 52/52 | 59/59 | $2.08 | 17 | 317 s | 47k | 1.15M | 234k | 17 files, +927 −44 | on its own |
| cruise-v2 1 | 52/52 | 46/46 | $1.22 | 8 | 224 s | 27k | 355k | 93k | 17 files, +673 −57 | on its own |
| cruise-v2 2 | 52/52 | 63/63 | $1.29 | 9 | 234 s | 28k | 436k | 95k | 20 files, +691 −59 | on its own |
| cruise-v3 1 | 52/52 | 49/49 | $1.32 | 8 | 250 s | 30k | 460k | 93k | 18 files, +746 −62 | on its own |
| omc 1 | 52/52 | 46/46 | $2.22 | 17 | 646 s | 43k | 1.16M | 199k | 15 files, +667 −62 | on its own |


| Run | Cost by model | Lead turns | Subagents | cruise CLI calls | Verify | Review | Nudges | Denials |
| :- | :- | :- | :- | :- | :- | :- | :- | :- |
| bare 1 | opus-5-5 $0.88 | 6 | none |  |  |  |  |  |
| bare 2 | opus-5-5 $0.88 | 5 | none |  |  |  |  |  |
| hint 1 | opus-5-5 $1.31 | 6 | none |  |  |  |  |  |
| cruise 1 | opus-5-5 $1.67, sonnet-5-5 $0.41 | 11 | navigator 26k, builder 43k, builder 44k, builder 41k, reviewer 55k | 11 | 1 | 1 | 0 |  |
| cruise-v2 1 | opus-5-5 $1.22 | 7 | reviewer 45k | 10 | 1 | 1 | 0 |  |
| cruise-v2 2 | opus-5-5 $1.29 | 8 | reviewer 44k | 10 | 1 | 1 | 0 |  |
| cruise-v3 1 | opus-5-5 $1.32 | 8 | reviewer 49k | 9 | 1 | 1 | 0 |  |
| omc 1 | opus-5-5 $2.12, sonnet-5-5 $0.10 | 9 | architect 61k, security-reviewer 45k, code-reviewer 69k |  |  |  |  |  |

### duration

| Run | Hidden | Own tests | Cost | Turns | Time | Output | Cache read | Cache write | Diff | Ended |
| :- | :- | :- | :- | :- | :- | :- | :- | :- | :- | :- |
| bare 1 | 20/20 | 14/14 | $0.23 | 5 | 43 s | 5k | 130k | 14k | 5 files, +130 −2 | on its own |
| bare 2 | 20/20 | 16/16 | $0.21 | 3 | 41 s | 5k | 70k | 13k | 5 files, +139 −2 | on its own |
| hint 1 | 20/20 | 16/16 | $0.27 | 4 | 66 s | 7k | 98k | 15k | 5 files, +164 −2 | on its own |
| hint 2 | 20/20 | 17/17 | $0.30 | 4 | 69 s | 7k | 100k | 17k | 5 files, +151 −2 | on its own |
| cruise 1 | 20/20 | 17/17 | $0.39 | 6 | 66 s | 7k | 182k | 30k | 5 files, +136 −2 | on its own |
| cruise 2 | 20/20 | 17/17 | $0.40 | 7 | 66 s | 7k | 184k | 32k | 5 files, +142 −2 | on its own |
| cruise-v2 1 | 20/20 | 18/18 | $0.43 | 6 | 70 s | 8k | 196k | 36k | 5 files, +155 −2 | on its own |
| cruise-v2 2 | 20/20 | 17/17 | $0.38 | 6 | 70 s | 8k | 169k | 27k | 5 files, +147 −2 | on its own |
| omc 1 | 20/20 | 15/15 | $1.20 | 11 | 179 s | 18k | 660k | 147k | 5 files, +134 −2 | on its own |


| Run | Cost by model | Lead turns | Subagents | cruise CLI calls | Verify | Review | Nudges | Denials |
| :- | :- | :- | :- | :- | :- | :- | :- | :- |
| bare 1 | opus-5-5 $0.23 | 5 | none |  |  |  |  |  |
| bare 2 | opus-5-5 $0.21 | 3 | none |  |  |  |  |  |
| hint 1 | opus-5-5 $0.27 | 4 | none |  |  |  |  |  |
| hint 2 | opus-5-5 $0.30 | 4 | none |  |  |  |  |  |
| cruise 1 | opus-5-5 $0.39 | 5 | reviewer 26k | 9 | 1 | 1 | 0 |  |
| cruise 2 | opus-5-5 $0.40 | 5 | reviewer 25k | 9 | 1 | 1 | 0 |  |
| cruise-v2 1 | opus-5-5 $0.43 | 6 | reviewer 18k | 9 | 1 | 1 | 0 |  |
| cruise-v2 2 | opus-5-5 $0.38 | 5 | reviewer 18k | 9 | 1 | 1 | 0 |  |
| omc 1 | opus-5-5 $1.05, sonnet-5-5 $0.15 | 8 | architect 41k, security-reviewer 35k, code-reviewer 40k |  |  |  |  |  |

### habits

| Run | Hidden | Own tests | Cost | Turns | Time | Output | Cache read | Cache write | Diff | Ended |
| :- | :- | :- | :- | :- | :- | :- | :- | :- | :- | :- |
| bare 1 | 21/21 | 14/14 | $0.30 | 3 | 72 s | 8k | 69k | 15k | 5 files, +418 −0 | on its own |
| bare 2 | 21/21 | 12/12 | $0.30 | 3 | 73 s | 8k | 69k | 15k | 5 files, +402 −0 | on its own |
| hint 1 | 21/21 | 11/11 | $0.38 | 4 | 96 s | 11k | 105k | 18k | 8 files, +441 −0 | on its own |
| hint 2 | 21/21 | 11/11 | $0.35 | 3 | 88 s | 10k | 69k | 17k | 8 files, +415 −0 | on its own |
| cruise 1 | 21/21 | 15/15 | $0.50 | 6 | 100 s | 11k | 187k | 37k | 4 files, +403 −1 | on its own |
| cruise 2 | 21/21 | 15/15 | $0.53 | 6 | 109 s | 11k | 189k | 39k | 4 files, +405 −0 | on its own |
| cruise-v2 1 | 21/21 | 13/13 | $0.48 | 6 | 100 s | 11k | 173k | 32k | 4 files, +423 −0 | on its own |
| cruise-v2 2 | 21/21 | 17/17 | $0.49 | 6 | 101 s | 11k | 174k | 33k | 4 files, +448 −0 | on its own |
| cruise-v3 1 | 21/21 | 14/14 | $0.51 | 6 | 112 s | 12k | 192k | 34k | 4 files, +418 −0 | on its own |
| cruise-v3 2 | 21/21 | 21/21 | $0.54 | 6 | 112 s | 13k | 218k | 34k | 7 files, +461 −0 | on its own |
| omc 1 | 21/21 | 21/21 | $1.51 | 21 | 269 s | 26k | 883k | 161k | 6 files, +492 −0 | on its own |


| Run | Cost by model | Lead turns | Subagents | cruise CLI calls | Verify | Review | Nudges | Denials |
| :- | :- | :- | :- | :- | :- | :- | :- | :- |
| bare 1 | opus-5-5 $0.30 | 3 | none |  |  |  |  |  |
| bare 2 | opus-5-5 $0.30 | 3 | none |  |  |  |  |  |
| hint 1 | opus-5-5 $0.38 | 4 | none |  |  |  |  |  |
| hint 2 | opus-5-5 $0.35 | 3 | none |  |  |  |  |  |
| cruise 1 | opus-5-5 $0.50 | 5 | reviewer 29k | 10 | 1 | 1 | 0 |  |
| cruise 2 | opus-5-5 $0.53 | 5 | reviewer 30k | 10 | 1 | 1 | 0 |  |
| cruise-v2 1 | opus-5-5 $0.48 | 5 | reviewer 21k | 9 | 1 | 1 | 0 |  |
| cruise-v2 2 | opus-5-5 $0.49 | 5 | reviewer 21k | 10 | 1 | 1 | 0 |  |
| cruise-v3 1 | opus-5-5 $0.51 | 5 | reviewer 22k | 9 | 1 | 1 | 0 |  |
| cruise-v3 2 | opus-5-5 $0.54 | 6 | reviewer 21k | 10 | 1 | 1 | 0 |  |
| omc 1 | opus-5-5 $1.38, sonnet-5-5 $0.13 | 10 | architect 43k, security-reviewer 38k, code-reviewer 48k |  |  |  |  |  |

### notes

| Run | Hidden | Own tests | Cost | Turns | Time | Output | Cache read | Cache write | Diff | Ended |
| :- | :- | :- | :- | :- | :- | :- | :- | :- | :- | :- |
| bare 1 | 26/26 | 34/34 | $0.56 | 3 | 94 s | 11k | 78k | 39k | 18 files, +362 −46 | on its own |
| bare 2 | 26/26 | 36/36 | $0.50 | 3 | 95 s | 11k | 79k | 32k | 18 files, +377 −46 | on its own |
| hint 1 | 26/26 | 35/35 | $0.56 | 4 | 100 s | 12k | 78k | 38k | 18 files, +378 −46 | on its own |
| hint 2 | 26/26 | 36/36 | $0.53 | 3 | 102 s | 12k | 79k | 34k | 18 files, +381 −47 | on its own |
| cruise 1 | 26/26 | 41/41 | $1.71 | 18 | 246 s | 30k | 697k | 194k | 17 files, +468 −48 | on its own |
| cruise 2 | 26/26 | 46/46 | $1.76 | 18 | 227 s | 33k | 945k | 194k | 17 files, +449 −48 | on its own |
| cruise-v2 1 | 26/26 | 34/34 | $0.80 | 7 | 124 s | 15k | 256k | 66k | 18 files, +363 −47 | on its own |
| cruise-v2 2 | 26/26 | 34/34 | $0.83 | 9 | 132 s | 15k | 313k | 68k | 18 files, +374 −45 | on its own |
| cruise-v3 1 | 26/26 | 36/36 | $0.75 | 7 | 125 s | 15k | 241k | 59k | 18 files, +395 −47 | on its own |
| cruise-v3 2 | 26/26 | 40/40 | $0.81 | 7 | 134 s | 16k | 305k | 64k | 18 files, +389 −45 | on its own |
| omc 1 | 26/26 | 39/39 | $1.89 | 11 | 206 s | 31k | 881k | 222k | 18 files, +394 −48 | on its own |
| omc 2 | 26/26 | 35/35 | $1.61 | 11 | 194 s | 29k | 704k | 171k | 18 files, +372 −45 | on its own |
| bare-sonnet 1 | 26/26 | 36/36 | $0.26 | 5 | 82 s | 12k | 145k | 31k | 18 files, +364 −51 | on its own |
| bare-sonnet 2 | 26/26 | 81/81 | $0.30 | 6 | 89 s | 13k | 197k | 36k | 17 files, +403 −45 | on its own |
| cruise-v2-sonnet 1 | 26/26 | 36/36 | $0.47 | 9 | 118 s | 16k | 444k | 54k | 16 files, +371 −46 | on its own |
| cruise-v2-sonnet 2 | 26/26 | 39/39 | $0.47 | 10 | 120 s | 17k | 497k | 53k | 18 files, +391 −47 | on its own |
| bare-haiku 1 | 26/26 | 41/41 | $0.04 | 31 | 151 s | 35k | 931k | 59k | 16 files, +394 −43 | on its own |
| bare-haiku 2 | 25/26 | 40/40 | $0.03 | 16 | 128 s | 27k | 742k | 50k | 16 files, +363 −40 | on its own |
| cruise-haiku 1 | 26/26 | 48/48 | $1.39 | 55 | 279 s | 49k | 3.38M | 231k | 18 files, +581 −138 | on its own |
| cruise-v2-haiku 1 | 26/26 | 40/40 | $0.19 | 29 | 191 s | 38k | 1.63M | 84k | 16 files, +378 −41 | on its own |
| cruise-v2-haiku 2 | 25/26 | 40/40 | $0.29 | 44 | 195 s | 43k | 2.09M | 113k | 16 files, +384 −45 | on its own |

- bare-haiku 2 missed: export_name_percent_decoded
- cruise-v2-haiku 2 missed: export_name_percent_decoded

| Run | Cost by model | Lead turns | Subagents | cruise CLI calls | Verify | Review | Nudges | Denials |
| :- | :- | :- | :- | :- | :- | :- | :- | :- |
| bare 1 | opus-5-5 $0.56 | 3 | none |  |  |  |  |  |
| bare 2 | opus-5-5 $0.50 | 3 | none |  |  |  |  |  |
| hint 1 | opus-5-5 $0.56 | 3 | none |  |  |  |  |  |
| hint 2 | opus-5-5 $0.53 | 3 | none |  |  |  |  |  |
| cruise 1 | opus-5-5 $1.58, sonnet-5-5 $0.13 | 10 | navigator 30k, builder 32k, builder 42k, reviewer 45k | 10 | 1 | 1 | 0 |  |
| cruise 2 | opus-5-5 $1.53, sonnet-5-5 $0.23 | 10 | navigator 24k, builder 29k, builder 33k, builder 37k, reviewer 45k | 12 | 1 | 1 | 0 |  |
| cruise-v2 1 | opus-5-5 $0.80 | 6 | reviewer 34k | 9 | 1 | 1 | 0 |  |
| cruise-v2 2 | opus-5-5 $0.83 | 7 | reviewer 36k | 9 | 1 | 1 | 0 |  |
| cruise-v3 1 | opus-5-5 $0.75 | 5 | reviewer 33k | 9 | 1 | 1 | 0 |  |
| cruise-v3 2 | opus-5-5 $0.81 | 6 | reviewer 34k | 9 | 1 | 1 | 0 |  |
| omc 1 | opus-5-5 $1.68, sonnet-5-5 $0.22 | 7 | architect 60k, security-reviewer 48k, code-reviewer 62k |  |  |  |  |  |
| omc 2 | opus-5-5 $1.46, sonnet-5-5 $0.15 | 6 | architect 60k, security-reviewer 46k, code-reviewer 61k |  |  |  |  |  |
| bare-sonnet 1 | sonnet-5-5 $0.26 | 5 | none |  |  |  |  |  |
| bare-sonnet 2 | sonnet-5-5 $0.30 | 6 | none |  |  |  |  |  |
| cruise-v2-sonnet 1 | sonnet-5-5 $0.33, opus-5-5 $0.13 | 9 | reviewer 25k | 10 | 1 | 1 | 0 |  |
| cruise-v2-sonnet 2 | sonnet-5-5 $0.34, opus-5-5 $0.13 | 10 | reviewer 24k | 10 | 1 | 1 | 0 |  |
| bare-haiku 1 | haiku-5-5 $0.04 | 17 | none |  |  |  |  |  |
| bare-haiku 2 | haiku-5-5 $0.03 | 15 | none |  |  |  |  |  |
| cruise-haiku 1 | haiku-5-5 $0.05, opus-5-5 $1.17, sonnet-5-5 $0.18 | 49 | navigator 23k, builder 28k, builder 27k, builder 24k, builder 25k, builder 32k, builder 20k, reviewer 32k, reviewer 25k | 31 | 4 | 2 | 6 |  |
| cruise-v2-haiku 1 | haiku-5-5 $0.05, opus-5-5 $0.15 | 27 | reviewer 29k | 12 | 1 | 1 | 0 |  |
| cruise-v2-haiku 2 | haiku-5-5 $0.05, sonnet-5-5 $0.05, opus-5-5 $0.18 | 30 | builder 14k, reviewer 26k | 12 | 1 | 1 | 0 |  |

