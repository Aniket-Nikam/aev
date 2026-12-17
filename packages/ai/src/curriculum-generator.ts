import type { AllocationFamily, StageIndex } from '../../core/src/index.ts';
import { sanitizeMetadataText } from './sanitizer.ts';

export interface CurriculumIntakeProfile {
  discipline_name: string;
  current_knowledge: string;
  desired_expertise: string;
  learning_objectives: string[];
  declared_prerequisites: string[];
  weekly_available_hours: number;
  preferred_formats: Array<'youtube_playlist' | 'youtube_video' | 'docs_textbook' | 'practical_lab' | 'book' | 'research_paper'>;
  practical_application_goals: string;
  assessment_preference: string;
  allocation_family: AllocationFamily;
}

export interface ProposedCurriculumStageNode {
  stage_index: StageIndex;
  stage_title: string;
  topic_title: string;
  subtopics: string[];
  practical_exercises: string[];
  project_milestone: string;
  assessment_check: string;
  youtube_search_queries: string[];
  candidate_resources: Array<{
    title: string;
    proposed_url: string | null; // NULL unless real canonical URL verified externally
    verification_status: 'verified_live' | 'unverified_ai_suggestion';
    note: string;
  }>;
}

export interface ProposedCurriculumDraft {
  proposal_id: string;
  discipline_name: string;
  is_unfamiliar_domain: boolean;
  proposal_source: 'offline_template_fallback' | 'ai_groq';
  requires_user_approval: true;
  zero_fabricated_ids_verified: boolean;
  stages: ProposedCurriculumStageNode[];
  verification_warning: string;
}

/**
 * Generates an editable, stage-wise roadmap proposal for any custom discipline (e.g. Robotics, Compiler Design, Quantum Opt.).
 * Zero-fabrication guarantee:
 * - Never generates synthetic YouTube playlist IDs (PL...) or fake video URLs.
 * - Routes unfamiliar terms through explicit YouTube search queries & marks unverified leads `unverified_ai_suggestion`.
 */
export function buildUnverifiedCurriculumProposal(
  intake: CurriculumIntakeProfile,
  existingCatalogMatches: ReadonlyArray<{ resource_id: string; title: string; canonical_url: string }> = []
): ProposedCurriculumDraft {
  const safeName = sanitizeMetadataText(intake.discipline_name, 80);
  const stages: ProposedCurriculumStageNode[] = [
    {
      stage_index: 1,
      stage_title: 'Foundation',
      topic_title: `${safeName} Core Mental Models & Fundamentals`,
      subtopics: [
        `Vocabulary, core notation & problem framing in ${safeName}`,
        intake.declared_prerequisites.length ? `Prerequisite check: ${intake.declared_prerequisites.join(', ')}` : 'Baseline tooling setup',
      ],
      practical_exercises: [`Complete 3 unguided foundational drills anchored to: ${intake.practical_application_goals}`],
      project_milestone: `Minimal working starter artifact in ${safeName} demonstrating fundamentals cleanly.`,
      assessment_check: `Closed-book recall (target >= 75%) + ${intake.assessment_preference}`,
      youtube_search_queries: [`"${safeName}" university lecture playlist`, `"${safeName}" full course fundamentals`],
      candidate_resources: [
        ...existingCatalogMatches.slice(0, 2).map(m => ({
          title: m.title,
          proposed_url: m.canonical_url,
          verification_status: 'verified_live' as const,
          note: `Matched existing verified library entry (${m.resource_id})`,
        })),
        {
          title: `${safeName} Introductory University Lecture Search (Requires Verification)`,
          proposed_url: null,
          verification_status: 'unverified_ai_suggestion',
          note: 'No synthetic URL generated; run zero-cost public YouTube verification or paste canonical playlist URL manually.',
        },
      ],
    },
    {
      stage_index: 2,
      stage_title: 'Developing & Intermediate Integration',
      topic_title: `Applied ${safeName} Implementation & Debugging`,
      subtopics: intake.learning_objectives.length > 0 ? intake.learning_objectives.slice(0, 3) : [`Core applied workflows in ${safeName}`],
      practical_exercises: [`Build 2 incremental applied exercises totaling ~${Math.max(4, Math.round(intake.weekly_available_hours * 0.6))}h/week.`],
      project_milestone: `End-to-end applied project addressing real ${safeName} failure modes.`,
      assessment_check: 'Error analysis + comparative critique + timed practical defense.',
      youtube_search_queries: [`"${safeName}" intermediate project walkthrough`, `"${safeName}" architecture & trade-offs`],
      candidate_resources: [
        {
          title: `Practitioner Applied Playlist for ${safeName} (Unverified)`,
          proposed_url: null,
          verification_status: 'unverified_ai_suggestion',
          note: 'Must pass public HTTP playlist check before entering active plan queues.',
        },
      ],
    },
    {
      stage_index: 4,
      stage_title: 'Advanced & Specialist Mastery',
      topic_title: `${safeName}: ${sanitizeMetadataText(intake.desired_expertise, 80)}`,
      subtopics: ['Edge-case analysis & optimization', 'Primary literature / benchmark reproduction'],
      practical_exercises: ['Reproduce an authoritative open benchmark, paper, or commercial-grade redesign in the domain.'],
      project_milestone: `Portfolio-grade original synthesis in ${safeName}.`,
      assessment_check: 'External benchmark evaluation or rigorous adversarial rubric review.',
      youtube_search_queries: [`"${safeName}" advanced graduate lectures`, `"${safeName}" research seminar`],
      candidate_resources: [],
    },
  ];

  // Assert programmatically zero fake PL/watch?v URLs slipped in
  const zeroFabricated = stages.every(s =>
    s.candidate_resources.every(c => c.verification_status === 'verified_live' || c.proposed_url === null)
  );

  return {
    proposal_id: `prop-${Date.now()}`,
    discipline_name: safeName,
    is_unfamiliar_domain: existingCatalogMatches.length === 0,
    proposal_source: 'offline_template_fallback',
    requires_user_approval: true,
    zero_fabricated_ids_verified: zeroFabricated,
    stages,
    verification_warning:
      'All unverified AI/template curriculum leads carry `unverified_ai_suggestion` and omit invented URLs until verified via live public HTTP check or pasted manually.',
  };
}

/** Strict validator rejecting any proposed curriculum node containing invented YouTube playlist/video links without verified flag. */
export function validateProposedCurriculumDraft(draft: ProposedCurriculumDraft): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!draft.requires_user_approval) errors.push('Curriculum drafts must require explicit user approval.');
  for (const st of draft.stages) {
    for (const c of st.candidate_resources) {
      if (c.verification_status === 'unverified_ai_suggestion' && c.proposed_url !== null) {
        errors.push(`Unverified AI suggestion "${c.title}" must not attach unverified synthetic URL.`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}
