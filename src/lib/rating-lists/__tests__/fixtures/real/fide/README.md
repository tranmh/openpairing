# Real FIDE rating list fixtures

Per `CLAUDE.md`, real-world fixtures here come straight from the upstream
producer so that a wild-data breakage fails our smoke test instead of
silently regressing.

## blitz_rating_list_xml.zip

- **Source**: `https://ratings.fide.com/download/blitz_rating_list_xml.zip`
- **Downloaded**: 2026-05-01
- **Truncation**: streamed the original ~85 MB XML, kept the first 100
  `<player>` blocks, then re-zipped with the inner XML named `players_list.xml`.
  Roughly:

  ```bash
  curl -sL https://ratings.fide.com/download/blitz_rating_list_xml.zip -o blitz.zip
  unzip -p blitz.zip > full.xml
  # find the line of the 100th </player> close tag
  end=$(grep -n "</player>" full.xml | sed -n '100p' | cut -d: -f1)
  head -n "$end" full.xml > truncated.xml
  echo "</playerslist>" >> truncated.xml
  python3 -c "
  import zipfile
  with zipfile.ZipFile('blitz_rating_list_xml.zip', 'w', zipfile.ZIP_DEFLATED) as z:
      z.write('truncated.xml', arcname='players_list.xml')
  "
  ```

- **Why Blitz, not Standard**: Blitz was the smallest active list at download
  time (~7.7 MB compressed). The full Standard list (~80 MB compressed) is too
  large to commit, and the parser's behavior is identical across the three
  lists — only the URL differs. The streaming parser's OOM-safety against the
  ~400k-entry Standard list is verified separately by the manual memory check
  documented in `docs/plans/fide-elo-import.md`.

See `expectations.json` for the assertions a smoke test should make against
this fixture.
