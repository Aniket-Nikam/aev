# DISCIPLINE-ROADMAPS.md — 12-Discipline Curricula (Foundation to Research / Pro)

> **Canonical Scope**: Single source of truth for module sequences, topic coverage, prerequisite paths, and practical assignments across all 12 required disciplines, linked exclusively via **immutable canonical resource IDs** (`yt:pl:<PLAYLIST_ID>` and `ext:<discipline>:<slug>`) verified in RESOURCE-LIBRARY.json.
> **Automated Integrity Guard**: Verified by validate-curriculum.mjs (zero broken IDs, zero semantic mismatches, zero orphans).
> **Related Specs**: CURRICULUM-ARCHITECTURE.md · ASSESSMENT-RUBRICS.md

---

## 1. Cybersecurity
- **Stage 1 — Foundation (CS, C, Python, Linux CLI, SQL)**:
  - `yt:pl:PLhQjrBD2T381WAHyx1pq-sBfykqMBI7V4` (*CS50x 2024 Lectures*) & `yt:pl:PLhQjrBD2T383q7Vn8QnTsVgSvyLpsqL_R` (*CS50x 2025 Lectures*) — C memory layout, pointers, stack/heap, Python, algorithms.
  - `yt:pl:PLhQjrBD2T382v1MBjNOhPu9SiJ1fsD4C0` (*CS50's Introduction to Databases with SQL*) — SQL modeling & injection awareness.
  - `ext:cybersecurity:overthewire` (*OverTheWire Wargames*) — Bandit 0–34 & Natas 0–20 authorized Linux/web puzzles.
- **Stage 2 — Developing (Networking & Defensive Security Foundations)**:
  - `yt:pl:PLxbwE86jKRgMpuZuLBivzlM8s2Dk5lXBQ` (*Jeremy's IT Lab Free CCNA v1.1 200-301*, 126 videos) — OSI/TCP-IP, subnetting, VLANs, ARP, DNS, routing, network security.
  - `yt:pl:PLG49S3nxzAnl4QDVqK-hOnoqcSKEIDDuv` (*Professor Messer CompTIA SY0-701 Security+*, 121 videos) & `yt:pl:PLXY09CXRPFg0` (*CompTIA Security+ SY0-801 V8*) — cryptography, PKI, IAM, defensive operations.
- **Stage 3 — Intermediate (Web Security, Digital Forensics & Reverse Engineering)**:
  - `ext:cybersecurity:portswigger-academy` (*PortSwigger Web Security Academy*) — Apprentice & Practitioner labs (SQLi, XSS, SSRF, auth flaws) + secure coding patches.
  - `yt:pl:PLhixgUqwRTjz6VwU3uDK_Pk6F5Tl0KuoC` (*LiveOverflow General Security Education*) — first-principles vulnerability reasoning.
  - `yt:pl:PL1H1sBF1VAKUp9mElvX079qK3UNI2b3ek` (*John Hammond PicoCTF 2022 Reverse Engineering*) — Ghidra/objdump disassembly.
  - `yt:pl:PLlv3b9B16ZadqDQH0lTRO4kqn2P1g9Mve` (*13Cubed Introduction to Windows Forensics*) — NTFS `$MFT`, USN Journal, Registry, Event Logs.
- **Stage 4 — Advanced (Binary Exploitation, Malware Analysis, Memory Forensics, Cloud & Authorized Labs)**:
  - `ext:cybersecurity:pwn-college` (*pwn.college Authorized Security Dojos*) & `yt:pl:PL1H1sBF1VAKUBfdObXv_MeS4s3n8qwgeU` (*John Hammond PicoCTF 2022 Binary Exploitation*).
  - `yt:pl:PL1H1sBF1VAKWMn_3QPddayIypbbITTGZv` (*John Hammond Malware*) & `yt:pl:PLBf0hzazHTGMSlOI2HZGc08ePwut6A2Io` (*HackerSploit Malware Analysis*) — isolated offline VM sandbox static/dynamic analysis.
  - `yt:pl:PLlv3b9B16Zaf-uDlgouB0DMiPNYU_sJFN` (*13Cubed Introduction to Memory Forensics*) — Volatility RAM triage.
  - `yt:pl:PLrU93JvkXVl5TamdCdCwzqFs6vt5vySFi` (*AWS Cloud Security BootCamp 2023*) — cloud IAM, VPC boundaries & telemetry.
  - `yt:pl:PLidcsTyj9JXItWpbRtTg6aDEj10_F17x5` (*IppSec Unofficial CPTS Prep*) — disciplined enumeration & root-cause reporting.
- **Stage 5–6 — Expert & Security Research**:
  - `yt:pl:PLhixgUqwRTjydCoQW1kwA9llrNNy-zLQG` (*LiveOverflow CPU Vulnerabilities*) & `yt:pl:PLidcsTyj9JXJrgTzRYdwnUhUThb9bL9py` (*IppSec Techniques*).
  - Practical mandates: Exclusively authorized environments; write full vulnerability root-cause + defensive mitigation + detection rule documentation.

---

## 2. Philosophy
- **Stage 1 — Foundation (Formal Logic, Critical Thinking & Core Problems)**:
  - `yt:pl:PLS8vfA_ckeuZ9UjAHhA1q-ROZGuE_h21V` (*Mark Thorsby Introduction to Formal Logic*) — propositional logic, truth tables, natural deduction, predicate logic.
  - `yt:pl:PLtKNX4SfKpzUPk5wfkYeLt5ffUoJqoRNA` (*Wireless Philosophy Rationality*) & `yt:pl:PLtKNX4SfKpzWy2OxVPOTlPDLbqC1IIotO` (*Wi-Phi Ethics*).
  - `yt:pl:PLw4-Fp0S2dJYyGQl3XhbPb2ngYyrONJJh` (*University of Oxford: General Philosophy — Peter Millican*, curated mirror) & `ext:philosophy:oxford-general-podcasts` (*Oxford Podcasts: General Philosophy*) — skepticism, knowledge, induction, perception, free will.
- **Stage 2 — Developing (Ancient, Metaphysics & Classical Indian Philosophy)**:
  - `yt:pl:PLI4Pxl40nPpg` (*Gregory B. Sadler Musonius Rufus | Ancient Stoic Philosophy*).
  - `yt:pl:PLEA18FAF1AD9047B0` (*Yale Death with Shelly Kagan*) — Plato's *Phaedo*, dualism vs physicalism, personal identity, value theory.
  - `yt:pl:PLbMVogVj5nJQ2peNt_XPOq0qtLR5NMv4R` (*NPTEL Humanities and Social Sciences - Indian Philosophy*) — Nyaya *Pramana* epistemology, Samkhya, Buddhism, Vedanta.
- **Stage 3 — Intermediate (Political Philosophy, Epistemology & Philosophy of Science)**:
  - `yt:pl:PL2FD48CE33DFBEA7E` (*Yale The Moral Foundations of Politics with Ian Shapiro*) — Hobbes, Locke, utilitarianism, Marx, Rawls.
  - `yt:pl:PL-FlrQDbWkBMgdYoW-oQ3T7CIkRhe_xog` (*Oxford Philosophy of Physics: Philosophical physics videos*) & `ext:philosophy:sep` (*Stanford Encyclopedia of Philosophy (SEP)*) — epistemology, Popper/Kuhn philosophy of science, spacetime & realism.
- **Stage 4–6 — Advanced to Research (Mind, Language & Philosophy of AI)**:
  - `yt:pl:PLUl4u3cNGP61E-vNcDV0w5xpsIBYNJDkU` (*MIT 6.868J The Society of Mind*).
  - `yt:pl:PL4gvlOxpKKIj39RMQEPNnChTazyIXwDuI` (*Gregory B. Sadler John Searle*) — intentionality, speech acts, Chinese Room.
  - `yt:pl:PL4gvlOxpKKIg_xh-jLzEQ07ciJGkOFPPb` (*Gregory B. Sadler Thomas Nagel*) — subjective experience (*qualia*) & objectivity.
  - `yt:pl:PLIoJtB-3EmfE` (*Gregory B. Sadler Alan Turing*) — computation, intelligence & classic objections.
  - Practical mandates: Formal premise-conclusion argument reconstructions, steelmanned objections, closed-book defenses, and critical analytical essays.

---

## 3. Artificial Intelligence
- **Stage 1 — Foundation (Mathematical Intuition & Deep Learning Primer)**:
  - `yt:pl:PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi` (*3Blue1Brown Neural networks*) — paired with Linear Algebra & Calculus in Discipline 4.
  - `yt:pl:PLtBw6njQRU-rwp5__7C0oIVt26ZgjG9NI` (*MIT 6.S191: Introduction to Deep Learning*) — 90-video foundation across CNNs, RNNs, Transformers, generative modeling, and safety.
- **Stage 2 — Developing (Implementations from Scratch)**:
  - `yt:pl:PLAqhIrjkxbuWI23v9cThsA9GvCAUhRvKZ` (*Andrej Karpathy Neural Networks: Zero to Hero*) — implement `micrograd`, `makemore`, backprop, and GPT-2 from blank files.
- **Stage 3 — Intermediate (Classical ML, Deep Vision & ML Engineering)**:
  - `yt:pl:PLoROMvodv4rMiGQp3WXShtMGgzqpfVfbU` (*Stanford CS229 Machine Learning*) — GLMs, kernels, EM, learning theory.
  - `yt:pl:PLoROMvodv4rOmsNzYBMe0gJY2XS8AQg16` (*Stanford CS231N Deep Learning for Computer Vision I 2025*).
  - `yt:pl:PL1T8fO7ArWleMMI8KPJ_5D5XSlovTW_Ur` (*Full Stack Deep Learning - 2022*) & `ext:ai:huggingface-learn` (*Hugging Face Open Courses*).
- **Stage 4 — Advanced (NLP, Transformers & Deep RL)**:
  - `yt:pl:PLoROMvodv4rOSH4v6133s9LFPRHjEmbmJ` (*Stanford CS224N Natural Language Processing with Deep Learning*).
  - `yt:pl:PLKq1TCpsv3Y4` (*UC Berkeley CS 185/285: Deep Reinforcement Learning*) — MDPs, PPO, actor-critic, offline RL.
- **Stage 5–6 — Expert & Research (LLM Systems, Safety & Paper Reproduction)**:
  - `yt:pl:PLoROMvodv4rMqXOcazWaTUHhq-yembLCV` (*Stanford CS336: Language Modeling from Scratch*) — tokenization, GPU kernels, scaling laws, distributed training.
  - `yt:pl:PLo2EIpI_JMQvQZm-kVlz4wY1vWF0LBcf5` (*Hugging Face Post-training Agents*) — verifiable rewards & agent safety/evals.
  - Practical mandates: From-scratch reproductions, controlled ablations, interpretability probes, and rigorous failure analysis.

---

## 4. Data Science and Mathematics
- **Stage 1 — Foundation (Visual Math, Python, SQL & EDA)**:
  - `yt:pl:PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab` (*3Blue1Brown Essence of linear algebra*) & `yt:pl:PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr` (*3Blue1Brown Essence of calculus*).
  - `yt:pl:PLWKjhJtqVAblvI1i46ScbKV2jH1gdL7VQ` (*freeCodeCamp Data Analysis with Python Course*), `ext:data-science:kaggle-learn` (*Kaggle Learn*), & [Bridge: Cybersecurity / SQL] `yt:pl:PLhQjrBD2T382v1MBjNOhPu9SiJ1fsD4C0` (*CS50's Introduction to Databases with SQL*).
- **Stage 2 — Developing (Rigorous Linear Algebra & Probability)**:
  - `yt:pl:PLE7DDD91010BC51F8` (*MIT 18.06 Linear Algebra, Gilbert Strang*).
  - `yt:pl:PL2SOU6wwxB0uwwH80KTQ6ht66KWxbzTIo` (*Harvard Statistics 110: Probability*) & `ext:data-science:anki` (*Anki Spaced Repetition*).
- **Stage 3 — Intermediate (Statistical Inference, Modeling & Resampling)**:
  - `yt:pl:PLblh5JKOoLUJi29IizTBupf0Yrn1l6ntB` (*StatQuest Maximum Likelihood*), `yt:pl:PLblh5JKOoLUKxzEP5HA2d-Li7IJkHfXSe` (*StatQuest Logistic Regression*), `yt:pl:PLblh5JKOoLULU0irPgs1SnKO6wqVjKUsQ` (*StatQuest XGBoost*).
  - `yt:pl:PLPHXc20GewP8J56CisONS_mFZWZAfa7jR` (*UC Berkeley Data 100*) — SQL, EDA, bootstrapping, experimental design.
  - `yt:pl:PLoROMvodv4rOzrYsAxzQyHb8n_RWNuS1e` (*Stanford Statistical Learning with R*, 104 videos) & `ext:data-science:islp` (*ISLP Free Textbook*).
- **Stage 4 — Advanced (Bayesian Reasoning & Time-Series Forecasting)**:
  - `yt:pl:PLDcUM9US4XdNOlqSyhe38US8mFgmqzI14` (*Richard McElreath Statistical Rethinking 2026*) — generative Bayesian DAGs, MCMC, hierarchical models.
  - `yt:pl:PLvcbYUQ5t0UHOLnBzl46_Q6QKtFgfMGc3` (*ritvikmath Time Series Analysis*) — stationarity, AR/ARIMA/SARIMA, leak-free walk-forward backtests.
- **Stage 5–6 — Expert & Research (Causal Inference)**:
  - `yt:pl:PLoazKTcS0RzZ1SUgeOgc6SWt51gfT80N0` (*Brady Neal Causal Inference*) — DAGs, d-separation, backdoor, IV, DiD, synthetic validation.

---

## 5. Prompt Engineering and Context Engineering
- **Stage 1 — Foundation (Instruction Hierarchy, Zero/Few-Shot & Structured Outputs)**:
  - `ext:prompt-eng:openai-guides` (*OpenAI Prompt Engineering & Evals Guides*) & `yt:pl:PLkDaE6sCZn6Fowk0hfL5O5uZWWQegaQz5` (*DeepLearning.AI Courses*, 148 sessions).
- **Stage 2 — Developing (Context Construction, Caching, Cost & Multimodal)**:
  - `ext:prompt-eng:anthropic-docs` (*Anthropic Prompt & Context Engineering Docs*), `yt:pl:PLf2m23nhTg1PBzCb-nOGFH6NFYSkkVuZ5` (*Anthropic Developers*), & `yt:pl:PLXkAloK-eqco` (*OpenAI Builders*).
- **Stage 3 — Intermediate (RAG, Tool Calling & Model Context Protocol)**:
  - `yt:pl:PLo2EIpI_JMQsw73Q7febEuUFBFcqIg2Mq` (*Hugging Face Intro to Agents*) & `yt:pl:PLo2EIpI_JMQsPJATwtcwi0Kw0io7Izloi` (*Hugging Face MCP Course*).
- **Stage 4–6 — Advanced to Research (Context Compression, Injection Boundaries & Controlled Evals)**:
  - `yt:pl:PLf2m23nhTg1P5BsOHUOXyQz5RhfUSSVUi` (*Anthropic Code w/ Claude Developer Conference*).
  - Practical mandates: Versioned labeled eval sets (`N >= 25–100`), controlled prompt A/B comparisons measuring accuracy + token cost, and adversarial prompt-injection test suites.

---

## 6. Frontend Engineering
- **Stage 1 — Foundation (Semantic HTML, Accessibility & CSS)**:
  - `yt:pl:PL4cUxeGkcC9gQeDH6xYhmO-db2mhoTSrT` (*Net Ninja CSS Tutorials For Beginners*), `ext:frontend:mdn` (*MDN Web Docs*), & `ext:frontend:the-odin-project` (*The Odin Project*).
- **Stage 2 — Developing (Intrinsic Responsive Layouts, DOM & JavaScript)**:
  - `yt:pl:PL4-IK0AVhVjODqX-gN6KH68Tt_zrYiTwA` (*Kevin Powell Responsive CSS*) & `yt:pl:PL4-IK0AVhVjNDRHoXGort7sDWcna8cGPA` (*Kevin Powell Build Responsive Website*).
  - `yt:pl:PLWKjhJtqVAbleDe3_ZA8h3AO2rXar-q2V` (*freeCodeCamp JavaScript Tutorials*).
- **Stage 3–4 — Intermediate to Advanced (TypeScript, React, Rendering, Performance & Testing)**:
  - `yt:pl:PLZlA0Gpn_vH_z2fqIg50_POJrUkJgBu7g` (*Web Dev Simplified TypeScript*) & `yt:pl:PLZlA0Gpn_vH8Bqoo3cG2tpSwiZ2VZyu51` (*Web Dev Simplified Next.js*).
- **Stage 5–6 — Expert & Creative Development (Motion Systems, SVG/Canvas & WebGL)**:
  - `yt:pl:PLLLrVKlAVicI6WGNjM1eh4iF_gJPhnOUu` (*GSAP - the essentials*).

---

## 7. Backend Engineering and System Design
- **Stage 1 — Foundation (OS Processes/Threads, HTTP & SQL)**:
  - `yt:pl:PLQnljOFTspQU2bFV-N5Ix-Qg9A3WAik7N` (*Hussein Nasser OS Fundamentals*) & [Bridge: Cybersecurity / SQL] `yt:pl:PLhQjrBD2T382v1MBjNOhPu9SiJ1fsD4C0` (*CS50 SQL*).
- **Stage 2 — Developing (APIs, Auth, Networking & Testing)**:
  - `yt:pl:PLQnljOFTspQWGuRmwojJ6LiV0ejm6eOcs` (*Hussein Nasser Backend Engineering Intermediate*) & `ext:backend:full-stack-open` (*University of Helsinki Full Stack Open*).
- **Stage 3 — Intermediate (Database Internals, Indexing, Queues & Architecture)**:
  - `yt:pl:PLQnljOFTspQXjD0HOzN7P2tgzu7scWpl2` (*Hussein Nasser Database Engineering*, 117 videos) & `yt:pl:PLCRMIe5FDPsd0gVs500xeOewfySTsmEjf` (*ByteByteGo System Design Fundamentals*, 104 videos).
- **Stage 4 — Advanced (Storage Engines, Concurrency & Outages)**:
  - `yt:pl:PLQnljOFTspQUybacGRk1b_p13dgI-SmcZ` (*Hussein Nasser Backend Engineering Advanced*) & `yt:pl:PLSE8ODhjZXjZaHA6QcxDfJ0SIWBzQFKEG` (*CMU 15-445 Intro to Database Systems*).
- **Stage 5–6 — Expert & Research (Distributed Consensus)**:
  - `yt:pl:PLrw6a1wE39_tb2fErI4-WkMbsvGQk9_UB` (*MIT 6.824 Distributed Systems*) — Raft, linearizability, Spanner, fault-tolerant replication.

---

## 8. UI/UX Design
- **Stage 1 — Foundation (Visual Hierarchy, Type, Spacing & Usability Heuristics)**:
  - `yt:pl:PLJOFJ3Ok_idvPF_Ya79-a9_DDb4aD1mRW` (*NNgroup UX Basics*) & `yt:pl:PL0lNJEnwfVVOQ8qKmLoT7tLdTDKhEDzmG` (*DesignCourse Learn UI/UX in 30 Days*).
- **Stage 2 — Developing (UI Patterns, Information Architecture & Visual Design)**:
  - `yt:pl:PLJOFJ3Ok_idv1fnknvyuf3DfP55lc9ENn` (*NNgroup User Interface Design*) & `yt:pl:PLJOFJ3Ok_idvUYjzOxK7_fVtChRUZSPck` (*NNgroup Visual Design in UX*).
- **Stage 3 — Intermediate (Figma Design Systems, Tokens & Prototyping)**:
  - `yt:pl:PLXC_gcsKLD6lovcamt6i27q0hbXq6fmwi` (*Flux Academy Figma*).
- **Stage 4–6 — Advanced to Pro (UX Research, Usability Testing & Original Critiques)**:
  - `yt:pl:PLJOFJ3Ok_idtiMTz8fAiF1ElcKJM7Rncj` (*NNgroup UX Research Methods & Usability Testing*, 134 videos).

---

## 9. Website Redesigning and Creative Web Development (Example Studio)
- **Stage 1 — Foundation (Auditing, Conversion Architecture & Copy Clarity)**:
  - `yt:pl:PL0lNJEnwfVVNHr6Rm7EJefYsJQK_xVnRL` (*DesignCourse Rapid ReDesigns (RRD)*) & `ext:web-redesign:calendly` (*calendly.com conversion flow study*).
- **Stage 2 — Developing (Art Direction, Editorial Composition & Brand Voice)**:
  - `yt:pl:PLXC_gcsKLD6l2xLmptOlvSr_F1XiU57Ar` (*Flux Academy Cutting-Edge Web Design Trends*), `ext:web-redesign:revaprasetya` (*revaprasetya.com*), & `ext:web-redesign:gitbook` (*gitbook.com*).
- **Stage 3 — Intermediate (Interactive Storytelling & Motion)**:
  - `yt:pl:PLXC_gcsKLD6n1n2r44UnTkhuPQmSYK34m` (*Flux Academy Framer Tutorials*), `ext:web-redesign:jumptask` (*jumptask.io*), `ext:web-redesign:autohaus-framer` (*autohaus.framer.website*), & `ext:web-redesign:awwwards-godly` (*Awwwards & Godly*).
- **Stage 4–6 — Studio Production (WebGL Restraint, Performance, SEO & Example Portfolio)**:
  - `yt:pl:PL0lNJEnwfVVO4sNO2WDq_h73w-eHQStCB` (*DesignCourse Three.js*).
  - Real portfolio execution: Original redesign audits, wireframes, and production builds for **Example School** and **Example Gallery** (never copying references).

---

## 10. Business, Entrepreneurship and Customer Acquisition (Example Studio)
- **Stage 1 — Foundation (Startup Mechanics, Market Research & Positioning)**:
  - `yt:pl:PLQ-uHSnFig5MaafmEhFox7rO-b0RxQth-` (*Y Combinator How to Start a Startup*) & `yt:pl:PLEb7ftOB0yf0` (*Y Combinator Startup School 2026*).
- **Stage 2–3 — Developing to Intermediate (Agency Packaging, Discovery Calls & Ethical Prospecting)**:
  - `yt:pl:PLXC_gcsKLD6mtQh4jwUOfETTeko_Th4sV` (*Flux Academy How to GROW your web design business*).
  - `yt:pl:PLzKJi2GjpkEHB1_ejU9Md7oiwwMYmXIYT` (*The Futur Sales Conversation Mastery Workshop*).
  - Focus: Researching prospective businesses in **three markets** manually using zero-cost public sources, writing bespoke diagnostic redesign audits, and keeping all outreach strictly user-approved.
- **Stage 4–6 — Advanced to Operational Mastery**: Value-based pricing, proposals, scope boundaries, onboarding SOPs, client retention, and agency financial literacy.

---

## 11. Guitar
- **Stage 1 — Foundation (Posture, Tuning, Open Chords & Rhythm)**:
  - `yt:pl:PLlwfspJqZ126JHOY5rTkKCSAp2Ua907-v` (*JustinGuitar Grade 1 - Beginner Guitar Course*, 79 videos), `yt:pl:PLlwfspJqZ125O4X-c9CokWD5a7aeYz40G` (*JustinGuitar Grade 1 Module 1*), & `yt:pl:PLP3kvqg_Ut85O11T56_oBq-2qyfja8NWe` (*Marty Music Beginner Acoustic Guitar*).
- **Stage 2 — Developing (F Barre Chord, Pentatonics, Applied Theory & Ear Training)**:
  - `yt:pl:PLlwfspJqZ127Mf3ilux771YB9BYgEu917` (*JustinGuitar Grade 2 - Beginner Guitar Course*, 72 videos) — completes Grade 1 → Grade 3 progression bridge.
  - `yt:pl:PLTR7Cy9Sv2871cnw9sw6p968TL1JE8J3s` (*Signals Music Studio New to Music Theory? Start here!*).
  - `yt:pl:PL40pFkWbVtdk0NVhK5V8dWM2W_-aXY918` (*EPIC Ear Training*, 18 videos) + `ext:guitar:musictheory-exercises` (*musictheory.net Free Interactive Ear & Interval Exercises*).
- **Stage 3 — Intermediate (Fingerstyle, C-Shape Voicings & Rhythm Subdivisions)**:
  - `yt:pl:PLlwfspJqZ124j42GEgFXoZarvPoXNPXi1` (*JustinGuitar Grade 3 | Module 17 - Fingerstyle & C Shapes*) & `yt:pl:PLTR7Cy9Sv287VpCuY8X1PPvfiJw63Q9bb` (*Signals Music Studio Rhythm Concepts, Lessons, + Studies*).
- **Stage 4–6 — Advanced to Repertoire Mastery**:
  - `yt:pl:PLlOo04r1Bet78w3bEbQVRcRSXz36K6CLy` (*Paul Davids Guitar exercises*) & `yt:pl:PLlwfspJqZ1268vqZx7IVpGKYaxZRxQqR4` (*JustinGuitar Grade 7 - Advanced Guitar Course*, 45 public videos).
  - Practical mandates: 65%+ physical instrument practice with metronome BPM logs, 1-minute clean chord transition counts, ear-training interval accuracy (`>= 90%`), and dated audio recordings.

---

## 12. Drawing and Visual Art
- **Stage 1 — Foundation (Line Control, 3D Boxes & Basic Observation)**:
  - `yt:pl:PLA7yj0dxiUGv7k8ohEt15EtMz9PTckNXw` (*Drawabox Videos*) + `ext:drawing-art:drawabox` (*Drawabox Written Curriculum & 250 Box Homework*), paired with `yt:pl:PLtG4P3lq8RHHMNwxuVk0IcGRtPGHi4vN9` (*Proko Drawing Basics*).
- **Stage 2 — Developing (Perspective & Structured Practice in Krita/Paper)**:
  - `yt:pl:PLtG4P3lq8RHFoefyASDnGxFtsjxpelkTK` (*Proko The Perspective Course*) & `yt:pl:PLzDE6rf7BxBL9GDZnwQL0pkQDXErM9G5z` (*Marc Brunet BEGINNER ARTISTS, START HERE!*), supported by `ext:drawing-art:krita` (*Krita Open-Source Digital Painting Suite*).
- **Stage 3 — Intermediate (Value, Light, Shadow & Color Theory)**:
  - `yt:pl:PLLmXZMqb_9sbOohR0M9HUPuqv6zuWlMpB` (*Marco Bucci Light, Shading, and Color Fundamentals*).
- **Stage 4–6 — Advanced to Original Portfolio (Anatomy, Shape Design & Composition)**:
  - `yt:pl:PLflflDShjUKH4EfZyf0vuKEuqeqvlV0Qd` (*Sinix Design Anatomy Quick Tips*) & `yt:pl:PL3BE843C2DE5DC6AC` (*Sinix Design Art Theory Tutorials*).
  - Practical mandates: Dated physical sheets or Krita files, 50% rule adherence, and 60/90-day same-subject comparison portfolio critiques.
