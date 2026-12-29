export class PlayerBuilder {
  private data: Record<string, unknown> = {};

  static create(index: number): PlayerBuilder {
    return new PlayerBuilder().withDefaults(index);
  }

  withDefaults(index: number): this {
    this.data = {
      name: `Player ${String(index).padStart(3, "0")}`,
      ratingNational: Math.max(1000, 2400 - index * 25),
      ratingInternational: Math.max(1000, 2400 - index * 25),
      federation: "AUT",
    };
    return this;
  }

  withName(name: string): this {
    this.data.name = name;
    return this;
  }

  withRating(national: number, international?: number): this {
    this.data.ratingNational = national;
    this.data.ratingInternational = international ?? national;
    return this;
  }

  withEmail(email: string): this {
    this.data.email = email;
    return this;
  }

  withBirthDate(date: string): this {
    this.data.birthDate = date;
    return this;
  }

  withClub(club: string, clubNumber?: number): this {
    this.data.club = club;
    if (clubNumber !== undefined) this.data.clubNumber = clubNumber;
    return this;
  }

  withGroup(group: string): this {
    this.data.group = group;
    return this;
  }

  withFideId(id: string): this {
    this.data.fideId = id;
    return this;
  }

  withFederation(fed: string): this {
    this.data.federation = fed;
    return this;
  }

  withTitle(title: string): this {
    this.data.title = title;
    return this;
  }

  withSex(sex: string): this {
    this.data.sex = sex;
    return this;
  }

  withPointsAdd(points: number): this {
    this.data.pointsAdd = points;
    return this;
  }

  build(): Record<string, unknown> {
    return { ...this.data };
  }
}

export interface GeneratePlayersOptions {
  clubCount?: number;
  groupSplit?: string[]; // e.g. ["A", "A", "A", "B", "B", "B"]
  withEmails?: boolean;
  startRating?: number;
  ratingSpread?: number;
}

export function generatePlayers(
  count: number,
  opts: GeneratePlayersOptions = {}
): Record<string, unknown>[] {
  const startRating = opts.startRating ?? 2400;
  const spread = opts.ratingSpread ?? 25;

  return Array.from({ length: count }, (_, i) => {
    const builder = PlayerBuilder.create(i + 1).withRating(
      Math.max(1000, startRating - i * spread)
    );

    if (opts.clubCount) {
      const clubIdx = (i % opts.clubCount) + 1;
      builder.withClub(`Club ${clubIdx}`, clubIdx);
    }

    if (opts.groupSplit && i < opts.groupSplit.length) {
      builder.withGroup(opts.groupSplit[i]);
    }

    if (opts.withEmails) {
      builder.withEmail(`player${i + 1}@e2e-test.local`);
    }

    return builder.build();
  });
}
