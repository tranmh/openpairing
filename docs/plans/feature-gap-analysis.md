# Feature Gap: swiss-manager vs openpairing

## Context
Comparison of swiss-manager (this repo) against ~/work/openpairing to identify missing features. Both are chess tournament management systems, but openpairing has a broader feature set.

## Features swiss-manager already has
Both repos share: Swiss/Round-Robin/Team tournaments, bbpPairings + JaVaFo engines, Buchholz/SB/direct encounter tiebreaks, TRF/Excel/JSON export, FIDE norm calculation, player registration/check-in/QR codes, Portal64/DSB integration, result submissions, categories, prize management, WAM mode, report layouts, forbidden pairs, club protection, acceleration.

---

## Missing Features (grouped by significance)

### A. Tournament Formats
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| **Knockout/Elimination** (single + double) | Yes | No |
| **Arena/Continuous pairing** (Lichess-style) | Yes | No |

### B. Additional Pairing Systems
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| Burstein pairing | Yes | No |
| Dubov pairing | Yes | No |
| Monrad pairing | Yes | No |
| Keizer pairing | Yes | No |

### C. Real-Time Online Play
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| WebSocket-based live games | Yes | No |
| Integrated chess board | Yes | No |
| Game clock with increment | Yes | No |
| Draw offers, resignation | Yes | No |
| PGN generation from played games | Yes | No |

### D. Fair Play & Moderation
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| Violation reporting (types, severity, workflow) | Yes | No |
| Player flags (warning, watch, banned + expiry) | Yes | No |
| Suspicious pattern detection & risk scoring | Yes | No |
| Performance accuracy analysis | Yes | No |

### E. Federation Support
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| ÖSB (Austrian) federation integration | Yes | No |
| SSB (Swiss) federation integration | Yes | No |
| Multiple federation IDs per player | Yes | Partial (FIDE + national) |
| Federation-specific rating reports (DWZ XML, ÖSB, SSB) | Yes | No |
| Rating history tracking | Yes | No |

### F. Export Formats
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| **PGN export** | Yes | No |
| **PDF export** (printable reports/pairings) | Yes | No |
| **XML export** (DWZ format for DSB) | Yes | No |
| CSV export | Yes | No |

### G. Notifications & Communication
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| In-app notifications | Yes | No |
| Email notifications (pairing published, etc.) | Yes | No |
| Push notifications (PWA) | Yes | No |
| Tournament announcements (priority, expiry) | Yes | No |

### H. Organization & Club Management
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| Organization entities (federation, club, private) | Yes | No |
| Organization member roles | Yes | No |
| Club entities with federation IDs | Yes | No |
| Club-player/team relationships | Yes | No |

### I. Analytics & Statistics
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| Platform-wide dashboard statistics | Yes | No |
| Player comparison (up to 5 players) | Yes | No |
| Performance rating trends | Yes | No |
| Leaderboards (by rating, category, federation) | Yes | No |

### J. Advanced Tournament Configuration
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| Private tournaments with invitation tokens | Yes | No |
| Hybrid mode (OTB + Online) | Yes | No |
| Multi-section tournaments | Yes | No |
| Auto-withdrawal after consecutive forfeits | Yes | No |
| Advanced bye config (max per player, allowed rounds, deadlines) | Yes | Partial |
| Sonderwertungen (special rankings by birth year/rating/gender) | Yes | Partial (categories) |
| Venue management (structured address data) | Yes | No |
| Entry fee / payment tracking | Yes | No |

### K. Team Tournament Enhancements
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| Lineup submission deadlines | Yes | No |
| Lineup validation (rating order enforcement + tolerance) | Yes | No |
| Captain/reserve designation | Yes | No |
| Season validity dates | Yes | No |
| Division/region tracking | Yes | No |

### L. Infrastructure & Platform
| Feature | openpairing | swiss-manager |
|---------|------------|---------------|
| Audit logging (all actions, IP, user agent) | Yes | No |
| Redis caching layer | Yes | No |
| Background workers (email, sync, reports) | Yes | No |
| Swagger/OpenAPI documentation | Yes | No |
| Multi-language i18n (DE + EN) | Yes | No |
| Comprehensive RBAC beyond 3 roles | Yes | No |

---

## Summary

The biggest gaps fall into these categories:
1. **Tournament formats**: Knockout and Arena modes
2. **Online play**: Full real-time chess with WebSocket (this is a major differentiator)
3. **Federation breadth**: ÖSB + SSB support, multi-federation IDs, rating history
4. **Export formats**: PGN, PDF, XML/DWZ
5. **Communication**: Notifications, announcements
6. **Fair play**: Violation reporting, player flags, risk scoring
7. **Organization model**: Clubs and organizations as first-class entities
8. **Analytics**: Dashboards, player comparison, leaderboards
9. **Platform infra**: Audit logging, caching, background jobs, i18n
