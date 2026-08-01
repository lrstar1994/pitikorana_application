export type FundraisingProjectStatus = "draft" | "active" | "funded" | "closed" | "archived";
export type ContributionDeclarationStatus =
  | "declared"
  | "pending_verification"
  | "clarification_requested"
  | "confirmed"
  | "not_found"
  | "cancelled";
export type ConfirmedContributionStatus = "confirmed" | "receipt_issued" | "corrected" | "cancelled";
export type PaymentMethodCode = "mobile_money" | "bank_transfer" | "cash" | "other";

export type FundraisingProject = {
  id: string;
  code: string;
  titleMg: string;
  titleFr: string;
  descriptionMg: string;
  descriptionFr: string;
  targetAmount: number | null;
  startsOn: string;
  endsOn: string;
  status: FundraisingProjectStatus;
  displayOrder: number;
  allowGeneralContributions: boolean;
  isDemo: boolean;
};

export type ContributionDeclaration = {
  id: string;
  projectId: string | null;
  personId: string | null;
  declaredDonorName: string;
  amount: number;
  paymentMethod: PaymentMethodCode;
  paymentReference: string;
  declaredSentAt: string;
  status: ContributionDeclarationStatus;
  donorNameVisible: boolean;
  amountVisible: boolean;
};

export type ConfirmedContribution = {
  id: string;
  declarationId: string | null;
  projectId: string | null;
  personId: string | null;
  donorDisplayName: string;
  amount: number;
  paymentMethod: PaymentMethodCode;
  paymentReference: string;
  receivedAt: string;
  verifiedAt: string;
  status: ConfirmedContributionStatus;
  internalReference: string;
  receiptNumber: string;
  donorNameVisible: boolean;
  amountVisible: boolean;
  razambeIdSnapshot: string | null;
  taranakaIdSnapshot: string | null;
  sampanaIdSnapshot: string | null;
};

export const demoFundraisingProjects: FundraisingProject[] = [
  {
    id: "project-temple",
    code: "TEMPLE-2026",
    titleMg: "Fanavaozana ny tempoly",
    titleFr: "Réfection du temple",
    descriptionMg: "Fanavaozana ireo faritra ilaina amin’ny tempolin’ny FJKM Falimanjaka.",
    descriptionFr: "Réfection des parties prioritaires du temple de la FJKM Falimanjaka.",
    targetAmount: 20_000_000,
    startsOn: "2026-07-01",
    endsOn: "2026-12-31",
    status: "active",
    displayOrder: 10,
    allowGeneralContributions: false,
    isDemo: true,
  },
  {
    id: "project-sound",
    code: "SON-2026",
    titleMg: "Fanamafisam-peo",
    titleFr: "Sonorisation",
    descriptionMg: "Fanatsarana ny fitaovana fanamafisam-peo ampiasain’ny fiangonana.",
    descriptionFr: "Amélioration des équipements de sonorisation de l’Église.",
    targetAmount: null,
    startsOn: "2026-08-01",
    endsOn: "",
    status: "active",
    displayOrder: 20,
    allowGeneralContributions: true,
    isDemo: true,
  },
  {
    id: "project-community",
    code: "FIARAHAMONINA-2026",
    titleMg: "Fanajariana ny toerana iombonana",
    titleFr: "Aménagement communautaire",
    descriptionMg: "Fanajariana toerana ho an’ny fihaonana sy ny asa iombonana.",
    descriptionFr: "Aménagement d’un espace pour les rencontres et activités communautaires.",
    targetAmount: 5_000_000,
    startsOn: "2026-03-01",
    endsOn: "2026-06-30",
    status: "funded",
    displayOrder: 30,
    allowGeneralContributions: false,
    isDemo: true,
  },
  {
    id: "project-archives",
    code: "TAHIRY-2025",
    titleMg: "Tahiry iombonana 2025",
    titleFr: "Fonds général 2025",
    descriptionMg: "Tetikasa ohatra efa voatahiry.",
    descriptionFr: "Projet de démonstration archivé.",
    targetAmount: null,
    startsOn: "2025-01-01",
    endsOn: "2025-12-31",
    status: "archived",
    displayOrder: 40,
    allowGeneralContributions: true,
    isDemo: true,
  },
];

export const demoContributionDeclarations: ContributionDeclaration[] = [
  {
    id: "declaration-pending-1",
    projectId: "project-temple",
    personId: "demo-001",
    declaredDonorName: "RAKOTOMALALA Jany",
    amount: 900_000,
    paymentMethod: "mobile_money",
    paymentReference: "DEMO-PENDING-001",
    declaredSentAt: "2026-07-28T09:30:00+03:00",
    status: "pending_verification",
    donorNameVisible: false,
    amountVisible: false,
  },
];

export const demoConfirmedContributions: ConfirmedContribution[] = [
  {
    id: "contribution-1",
    declarationId: "declaration-1",
    projectId: "project-temple",
    personId: "demo-001",
    donorDisplayName: "RAKOTOMALALA Jany",
    amount: 2_000_000,
    paymentMethod: "mobile_money",
    paymentReference: "DEMO-MVOLA-001",
    receivedAt: "2026-07-20T10:00:00+03:00",
    verifiedAt: "2026-07-20T11:00:00+03:00",
    status: "receipt_issued",
    internalReference: "PIT-DON-000001",
    receiptNumber: "DON-2026-000001",
    donorNameVisible: true,
    amountVisible: true,
    razambeIdSnapshot: "r1",
    taranakaIdSnapshot: "t1",
    sampanaIdSnapshot: "s1",
  },
  {
    id: "contribution-2",
    declarationId: "declaration-2",
    projectId: "project-temple",
    personId: "demo-002",
    donorDisplayName: "RAZAFIMANJATO Solo",
    amount: 1_500_000,
    paymentMethod: "bank_transfer",
    paymentReference: "DEMO-BANK-002",
    receivedAt: "2026-07-21T14:00:00+03:00",
    verifiedAt: "2026-07-21T15:30:00+03:00",
    status: "confirmed",
    internalReference: "PIT-DON-000002",
    receiptNumber: "",
    donorNameVisible: true,
    amountVisible: false,
    razambeIdSnapshot: "r1",
    taranakaIdSnapshot: "t1",
    sampanaIdSnapshot: "s1",
  },
  {
    id: "contribution-3",
    declarationId: "declaration-3",
    projectId: "project-temple",
    personId: null,
    donorDisplayName: "Famille RAKOTO / RASOA",
    amount: 1_000_000,
    paymentMethod: "mobile_money",
    paymentReference: "DEMO-OM-003",
    receivedAt: "2026-07-22T08:15:00+03:00",
    verifiedAt: "2026-07-22T09:00:00+03:00",
    status: "confirmed",
    internalReference: "PIT-DON-000003",
    receiptNumber: "",
    donorNameVisible: false,
    amountVisible: true,
    razambeIdSnapshot: "r1",
    taranakaIdSnapshot: "t1",
    sampanaIdSnapshot: "s2",
  },
  {
    id: "contribution-4",
    declarationId: "declaration-4",
    projectId: "project-temple",
    personId: "demo-005",
    donorDisplayName: "RAZAFY Lalao",
    amount: 350_000,
    paymentMethod: "cash",
    paymentReference: "",
    receivedAt: "2026-07-23T12:00:00+03:00",
    verifiedAt: "2026-07-23T12:20:00+03:00",
    status: "confirmed",
    internalReference: "PIT-DON-000004",
    receiptNumber: "",
    donorNameVisible: false,
    amountVisible: false,
    razambeIdSnapshot: "r1",
    taranakaIdSnapshot: "t1",
    sampanaIdSnapshot: "s1",
  },
  {
    id: "contribution-5",
    declarationId: null,
    projectId: "project-sound",
    personId: "demo-003",
    donorDisplayName: "RASOA Fara",
    amount: 1_200_000,
    paymentMethod: "cash",
    paymentReference: "",
    receivedAt: "2026-07-25T10:00:00+03:00",
    verifiedAt: "2026-07-25T10:20:00+03:00",
    status: "confirmed",
    internalReference: "PIT-DON-000005",
    receiptNumber: "",
    donorNameVisible: false,
    amountVisible: false,
    razambeIdSnapshot: "r1",
    taranakaIdSnapshot: "t1",
    sampanaIdSnapshot: "s1",
  },
  {
    id: "contribution-6",
    declarationId: null,
    projectId: "project-community",
    personId: "demo-004",
    donorDisplayName: "RAKOTO Honoré",
    amount: 5_500_000,
    paymentMethod: "bank_transfer",
    paymentReference: "DEMO-BANK-006",
    receivedAt: "2026-06-15T10:00:00+03:00",
    verifiedAt: "2026-06-15T11:00:00+03:00",
    status: "receipt_issued",
    internalReference: "PIT-DON-000006",
    receiptNumber: "DON-2026-000006",
    donorNameVisible: true,
    amountVisible: true,
    razambeIdSnapshot: "r1",
    taranakaIdSnapshot: "t1",
    sampanaIdSnapshot: "s1",
  },
];

const receivedStatuses = new Set<ConfirmedContributionStatus>(["confirmed", "receipt_issued", "corrected"]);

export function confirmedContributionsForProject(
  projectId: string,
  contributions: ConfirmedContribution[],
): ConfirmedContribution[] {
  return contributions.filter(
    (contribution) => contribution.projectId === projectId && receivedStatuses.has(contribution.status),
  );
}

export function projectMetrics(
  project: FundraisingProject,
  contributions: ConfirmedContribution[],
) {
  const confirmed = confirmedContributionsForProject(project.id, contributions);
  const confirmedTotal = confirmed.reduce((sum, contribution) => sum + contribution.amount, 0);
  const target = project.targetAmount;
  const progressPercent = target
    ? Math.round(((confirmedTotal / target) * 100) * 100) / 100
    : null;
  const remainingAmount = target ? Math.max(target - confirmedTotal, 0) : null;
  const distinctDonors = new Set(
    confirmed.map((contribution) => contribution.personId ?? `name:${contribution.donorDisplayName}`),
  ).size;
  return {
    confirmedTotal,
    remainingAmount,
    progressPercent,
    contributionCount: confirmed.length,
    distinctDonors,
  };
}

export function formatAriary(amount: number): string {
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(amount)} Ar`;
}

export function communityContributionDisplay(
  contribution: ConfirmedContribution,
  labels: { anonymous: string; hiddenAmount: string },
) {
  return {
    donor: contribution.donorNameVisible ? contribution.donorDisplayName : labels.anonymous,
    amount: contribution.amountVisible ? formatAriary(contribution.amount) : labels.hiddenAmount,
  };
}

export function managementContributionDisplay(contribution: ConfirmedContribution) {
  return {
    donor: contribution.donorDisplayName,
    amount: formatAriary(contribution.amount),
    paymentReference: contribution.paymentReference,
    internalReference: contribution.internalReference,
    receiptNumber: contribution.receiptNumber,
  };
}

export function createFundraisingProject(
  projects: FundraisingProject[],
  input: Omit<FundraisingProject, "id" | "isDemo">,
): FundraisingProject[] {
  if (!input.code.trim() || !input.titleMg.trim() || !input.titleFr.trim()) {
    throw new Error("project_required_fields");
  }
  if (input.targetAmount !== null && input.targetAmount <= 0) throw new Error("project_invalid_target");
  if (projects.some((project) => project.code.toLowerCase() === input.code.trim().toLowerCase())) {
    throw new Error("project_code_exists");
  }
  return [
    ...projects,
    {
      ...input,
      id: `project-${Date.now()}`,
      code: input.code.trim(),
      isDemo: true,
    },
  ];
}

export function updateFundraisingProject(
  projects: FundraisingProject[],
  id: string,
  updates: Partial<Omit<FundraisingProject, "id">>,
): FundraisingProject[] {
  return projects.map((project) => project.id === id ? { ...project, ...updates } : project);
}
