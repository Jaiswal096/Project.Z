import type { ProspectAccount, ProspectFilters } from '@/features/prospects/api/types';

export const PROSPECT_ACCOUNTS: ProspectAccount[] = [
  {
    id: 1,
    slug: 'cardlewick-truck-body',
    companyName: 'Cardlewick Truck Body Co.',
    domain: 'cardlewicktruck.com',
    tagline: 'Custom truck bodies and refrigerated trailers for Mid-Atlantic fleets.',
    industry: 'Motor vehicle manufacturing',
    staffRange: '51-200',
    headquarters: 'Vineland, New Jersey',
    status: 'Qualified',
    score: 96,
    sourceCount: 3,
    isSample: true,
    contactWindow: {
      status: 'reach_out_now',
      statusLabel: 'Reach out now',
      daysLeft: 202,
      progressPercent: 34,
      moneyMovedDate: 'OCT 04, 2026',
      bestWindowEndDate: 'JAN 02, 2027',
      windowClosesDate: 'JUL 01, 2027'
    },
    signals: [
      {
        id: 'sig-101',
        date: '2026-12-07',
        displayDate: 'DEC 07, 2026',
        category: 'permit',
        source: 'Cumberland County Permits',
        title: 'Electrical Inspection',
        summary:
          'The county signed off the electrical inspection for a new 2,000-amp service in the new building.',
        implication: 'Power is live on the new floor, so the fabrication lines can start running.'
      },
      {
        id: 'sig-102',
        date: '2026-12-05',
        displayDate: 'DEC 05, 2026',
        category: 'customs',
        source: 'U.S. Customs Manifests',
        title: 'Customs, incoming gear',
        summary:
          'U.S. customs lists 38 shipments to the plant this year. The latest, 18,400 kg of press brake tooling and a fiber laser, arrived in two 40-foot containers.',
        implication:
          'Machines are still arriving. The new production floor is being set up right now.'
      },
      {
        id: 'sig-103',
        date: '2026-10-04',
        displayDate: 'OCT 04, 2026',
        category: 'loan',
        source: 'SBA 7(a) & UCC Filings',
        title: 'Facility expansion financing',
        summary:
          'Recorded $2.4M equipment and building improvement facility tied to the Vineland Annex parcel.',
        implication:
          'Capital is already allocated for Q4-Q1 tooling, automation, and vendor onboarding.'
      }
    ],
    stakeholders: [
      {
        name: 'Dan Kowalski',
        role: 'VP of Plant Operations',
        department: 'Manufacturing',
        introPath: 'Shared board advisor via South Jersey Manufacturing Council',
        outreachHook:
          'Reference the 2,000-amp electrical sign-off and new press brake line commissioning.'
      },
      {
        name: 'Elena Morales',
        role: 'Director of Supply & Maintenance',
        department: 'Operations',
        introPath: 'Direct outbound · engaged with Vineland chamber brief',
        outreachHook: 'Offer maintenance scheduling and uptime tooling ahead of Q1 shift ramp.'
      }
    ],
    recommendedOpener:
      'Saw Cumberland County signed off the 2,000-amp electrical inspection on your Vineland annex just after the two fiber-laser containers cleared port—usually that is the exact week floor teams lock in monitoring and vendor tooling.'
  },
  {
    id: 2,
    slug: 'alder-cold-storage',
    companyName: 'Alder Cold Storage',
    domain: 'aldercoldstorage.com',
    tagline: 'Temperature-controlled warehousing and port-adjacent cold chain hubs.',
    industry: 'Refrigerated warehousing',
    staffRange: '201-500',
    headquarters: 'Tacoma, Washington',
    status: 'Qualified',
    score: 92,
    sourceCount: 3,
    isSample: true,
    contactWindow: {
      status: 'reach_out_now',
      statusLabel: 'Reach out now',
      daysLeft: 148,
      progressPercent: 42,
      moneyMovedDate: 'SEP 18, 2026',
      bestWindowEndDate: 'DEC 28, 2026',
      windowClosesDate: 'MAY 08, 2027'
    },
    signals: [
      {
        id: 'sig-201',
        date: '2026-11-29',
        displayDate: 'NOV 29, 2026',
        category: 'permit',
        source: 'Pierce County Building Dept',
        title: 'Ammonia refrigeration permit',
        summary:
          'Mechanical permit issued for a 48,000 sq ft blast-freezer bay expansion at Port Industrial Rd.',
        implication:
          'Cold-bay commissioning creates immediate demand for telemetry and compliance sensors.'
      },
      {
        id: 'sig-202',
        date: '2026-11-12',
        displayDate: 'NOV 12, 2026',
        category: 'customs',
        source: 'Port of Tacoma Manifests',
        title: 'Insulated panel & rack arrival',
        summary:
          'Four manifests totaling 41,200 kg of automated pallet shuttles and evaporator assemblies cleared.',
        implication: 'Hardware delivery puts live operations 6–8 weeks out.'
      },
      {
        id: 'sig-203',
        date: '2026-09-18',
        displayDate: 'SEP 18, 2026',
        category: 'loan',
        source: 'WA UCC Financing Statement',
        title: 'Industrial equipment lien',
        summary:
          'Senior lender filed UCC-1 covering cold-chain automation hardware and yard fleet upgrades.',
        implication: 'Multi-quarter capex budget is active and drawing down.'
      }
    ],
    stakeholders: [
      {
        name: 'Marcus Chen',
        role: 'Chief Operating Officer',
        department: 'Executive',
        introPath: 'Former colleague of port logistics partner',
        outreachHook: 'Focus on blast-freezer compliance telemetry before USDA audit sign-off.'
      }
    ],
    recommendedOpener:
      'With the 48,000 sq ft blast-freezer mechanical permit issued in Pierce County and pallet shuttle racks arriving at port, teams usually finalize dock visibility software before commissioning.'
  },
  {
    id: 3,
    slug: 'veritas-precision',
    companyName: 'Veritas Precision Machining',
    domain: 'veritasprecision.io',
    tagline: 'Five-axis aerospace and medical titanium contract manufacturing.',
    industry: 'Precision CNC machining',
    staffRange: '51-200',
    headquarters: 'Wichita, Kansas',
    status: 'Active Window',
    score: 88,
    sourceCount: 3,
    isSample: true,
    contactWindow: {
      status: 'reach_out_now',
      statusLabel: 'Reach out now',
      daysLeft: 174,
      progressPercent: 28,
      moneyMovedDate: 'OCT 21, 2026',
      bestWindowEndDate: 'JAN 19, 2027',
      windowClosesDate: 'JUN 03, 2027'
    },
    signals: [
      {
        id: 'sig-301',
        date: '2026-12-03',
        displayDate: 'DEC 03, 2026',
        category: 'hiring',
        source: 'KS Workforce & Job Postings',
        title: 'Second-shift CNC lead hiring',
        summary:
          'Posted 6 simultaneous openings for AS9100 quality engineers and 5-axis cell programmers.',
        implication:
          'Adding a second shift signals capacity commitment on new multi-year aerospace contracts.'
      },
      {
        id: 'sig-302',
        date: '2026-11-19',
        displayDate: 'NOV 19, 2026',
        category: 'customs',
        source: 'U.S. Customs Manifests',
        title: '5-axis spindle tooling import',
        summary:
          'Imported two pallets of palletized Swiss workholding and CMM probe assemblies from Zurich.',
        implication: 'Cell integration is underway on the Wichita shop floor.'
      },
      {
        id: 'sig-303',
        date: '2026-10-21',
        displayDate: 'OCT 21, 2026',
        category: 'filing',
        source: 'SEC Form D Registry',
        title: 'Growth capex round closed',
        summary: 'Filed $4.8M private placement designated for Wichita clean-room inspection wing.',
        implication: 'Fresh capital removes budget friction for quality and MES software.'
      }
    ],
    stakeholders: [
      {
        name: 'Hannah Lindstrom',
        role: 'VP of Quality & Engineering',
        department: 'Engineering',
        introPath: 'Direct outbound · AS9100 quality leadership',
        outreachHook:
          'Tie CMM probe delivery and second-shift hiring to automated First Article Inspection.'
      }
    ],
    recommendedOpener:
      'Noticed the October Form D filing for the Wichita clean-room wing and the six new AS9100 second-shift hires—typically that is when shop-floor telemetry and inspection workflows get standardized.'
  },
  {
    id: 4,
    slug: 'kestrel-plastics',
    companyName: 'Kestrel Composites Inc.',
    domain: 'kestrelplastics.com',
    tagline: 'Structural composite enclosures for grid storage and EV charging.',
    industry: 'Plastics & composite products',
    staffRange: '101-250',
    headquarters: 'Greenville, South Carolina',
    status: 'Active Window',
    score: 84,
    sourceCount: 2,
    isSample: true,
    contactWindow: {
      status: 'window_opening',
      statusLabel: 'Window opening',
      daysLeft: 230,
      progressPercent: 21,
      moneyMovedDate: 'NOV 02, 2026',
      bestWindowEndDate: 'FEB 14, 2027',
      windowClosesDate: 'JUL 29, 2027'
    },
    signals: [
      {
        id: 'sig-401',
        date: '2026-12-01',
        displayDate: 'DEC 01, 2026',
        category: 'permit',
        source: 'Greenville County Planning',
        title: 'Resin silo & ventilation permit',
        summary:
          'Air quality and structural foundation permit approved for two exterior bulk resin silos.',
        implication: 'Plant throughput is scaling 2x over the next two quarters.'
      },
      {
        id: 'sig-402',
        date: '2026-11-02',
        displayDate: 'NOV 02, 2026',
        category: 'loan',
        source: 'SC Industrial Bond Ledger',
        title: 'County industrial revenue bond',
        summary: 'Approved $3.1M industrial equipment bond tied to Greenville Plant #2.',
        implication: 'Procurement committee is actively locking in Q1-Q2 vendor contracts.'
      }
    ],
    stakeholders: [
      {
        name: 'Trevor Vance',
        role: 'Plant Director',
        department: 'Operations',
        introPath: 'Upstate SC Manufacturing Alliance member',
        outreachHook: 'Align deployment timeline with bulk silo installation before spring volume.'
      }
    ],
    recommendedOpener:
      'Following the Greenville industrial equipment bond and December resin-silo permit approval, plant teams usually evaluate batch traceability before line #2 goes live.'
  },
  {
    id: 5,
    slug: 'bramwell-intermodal',
    companyName: 'Bramwell Intermodal Corp.',
    domain: 'bramwellintermodal.com',
    tagline: 'Regional drayage, cross-docking, and container chassis maintenance.',
    industry: 'Freight & logistics',
    staffRange: '201-500',
    headquarters: 'Savannah, Georgia',
    status: 'Qualified',
    score: 90,
    sourceCount: 3,
    isSample: true,
    contactWindow: {
      status: 'reach_out_now',
      statusLabel: 'Reach out now',
      daysLeft: 162,
      progressPercent: 39,
      moneyMovedDate: 'SEP 28, 2026',
      bestWindowEndDate: 'DEC 30, 2026',
      windowClosesDate: 'MAY 22, 2027'
    },
    signals: [
      {
        id: 'sig-501',
        date: '2026-12-06',
        displayDate: 'DEC 06, 2026',
        category: 'permit',
        source: 'Chatham County Site Permits',
        title: 'Yard paving & gatehouse upgrade',
        summary:
          'Permitted 14-acre container drop yard with automated RFID gate lanes near Garden City Terminal.',
        implication:
          'Yard automation and dispatch software decisions happen right before gate activation.'
      },
      {
        id: 'sig-502',
        date: '2026-11-15',
        displayDate: 'NOV 15, 2026',
        category: 'filing',
        source: 'FMCSA Fleet Registry',
        title: 'Power-unit fleet expansion',
        summary: 'Added 28 registered Class 8 tractors and 60 chassis permits in Q4.',
        implication: 'Active fleet scaling strains manual dispatch and billing workflows.'
      },
      {
        id: 'sig-503',
        date: '2026-09-28',
        displayDate: 'SEP 28, 2026',
        category: 'loan',
        source: 'GA UCC Filings',
        title: 'Fleet & terminal credit line',
        summary: 'Filed $5.0M rolling-stock credit facility.',
        implication: 'Budget cleared for terminal infrastructure and software.'
      }
    ],
    stakeholders: [
      {
        name: 'Devon Brooks',
        role: 'VP of Terminal Operations',
        department: 'Logistics',
        introPath: 'Georgia Ports logistics working group',
        outreachHook: 'Focus on cutting gate turn-times on the new 14-acre Garden City yard.'
      }
    ],
    recommendedOpener:
      'Saw the Garden City RFID gate permit alongside 28 new tractor registrations—most Savannah drayage operators overhaul yard visibility right before the drop yard opens.'
  },
  {
    id: 6,
    slug: 'halcyon-metalworks',
    companyName: 'Halcyon Metalworks LLC',
    domain: 'halcyonmetal.com',
    tagline: 'Architectural aluminum extrusions and anodized facade assemblies.',
    industry: 'Primary metal fabrication',
    staffRange: '51-200',
    headquarters: 'Columbus, Ohio',
    status: 'Watchlist',
    score: 76,
    sourceCount: 2,
    isSample: true,
    contactWindow: {
      status: 'monitoring',
      statusLabel: 'Window opening',
      daysLeft: 248,
      progressPercent: 16,
      moneyMovedDate: 'NOV 14, 2026',
      bestWindowEndDate: 'FEB 28, 2027',
      windowClosesDate: 'AUG 16, 2027'
    },
    signals: [
      {
        id: 'sig-601',
        date: '2026-12-02',
        displayDate: 'DEC 02, 2026',
        category: 'hiring',
        source: 'OH Workforce Filings',
        title: 'Automation controls engineer search',
        summary: 'Opened reqs for PLC controls and anodizing line throughput leads.',
        implication: 'Early technical scoping phase before equipment RFQ.'
      },
      {
        id: 'sig-602',
        date: '2026-11-14',
        displayDate: 'NOV 14, 2026',
        category: 'loan',
        source: 'OH Development Financing',
        title: 'State manufacturing grant',
        summary: 'Awarded $850K modernization grant for Columbus extrusion press line.',
        implication: 'Vendor evaluation starts inside the next 45 days.'
      }
    ],
    stakeholders: [
      {
        name: 'Claire Bennett',
        role: 'Head of Engineering',
        department: 'Engineering',
        introPath: 'Direct outbound · Columbus Manufacturing Guild',
        outreachHook: 'Position pilot metrics aligned to the Ohio modernization grant milestones.'
      }
    ],
    recommendedOpener:
      'Congratulations on the Columbus extrusion modernization award—as you bring on the PLC controls lead, happy to share how mid-size fabricators benchmark line throughput.'
  }
];

export const fakeProspects = {
  getAll(filters: ProspectFilters) {
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.max(1, filters.limit ?? 10);
    const search = filters.search?.trim().toLowerCase() ?? '';
    const statuses = filters.status
      ? filters.status
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      : [];

    let items = [...PROSPECT_ACCOUNTS];

    if (search) {
      items = items.filter(
        (account) =>
          account.companyName.toLowerCase().includes(search) ||
          account.domain.toLowerCase().includes(search) ||
          account.industry.toLowerCase().includes(search) ||
          account.headquarters.toLowerCase().includes(search)
      );
    }

    if (statuses.length > 0) {
      items = items.filter((account) => statuses.includes(account.status.toLowerCase()));
    }

    if (filters.sort) {
      try {
        const parsed = JSON.parse(filters.sort) as Array<{ id: string; desc: boolean }>;
        if (parsed.length > 0) {
          const [{ id, desc }] = parsed;
          items = items.toSorted((a, b) => {
            let cmp = 0;
            if (id === 'companyName') cmp = a.companyName.localeCompare(b.companyName);
            else if (id === 'score') cmp = a.score - b.score;
            else if (id === 'daysLeft') {
              cmp = a.contactWindow.daysLeft - b.contactWindow.daysLeft;
            } else if (id === 'sourceCount') cmp = a.sourceCount - b.sourceCount;
            return desc ? -cmp : cmp;
          });
        }
      } catch {
        // Ignore malformed sort params from URL
      }
    }

    const total = items.length;
    const offset = (page - 1) * limit;
    const paginated = items.slice(offset, offset + limit);

    return {
      success: true,
      total_prospects: total,
      offset,
      limit,
      prospects: paginated
    };
  },

  getById(id: number) {
    const prospect = PROSPECT_ACCOUNTS.find((p) => p.id === id) ?? null;
    return {
      success: Boolean(prospect),
      prospect
    };
  },

  findByDomain(domain: string) {
    const normalized = domain.replace(/^www\./, '').toLowerCase();
    return PROSPECT_ACCOUNTS.find(
      (p) =>
        p.domain.toLowerCase() === normalized ||
        p.domain.replace(/^www\./, '').toLowerCase() === normalized
    );
  }
};
