Legacy tools
============

Tools from the original author, kept for reference. Nothing in the app or the
tests uses them. The Perl scripts need the `JSON` module (`tr2sankey.pl` also
`File::Slurp`, all but `tr2*` `Data::Dump`) and take an election saved by
*Export do JSONu*; they ignore invalid and empty ballots.

- `jph2borda.pl election.json N`: a Borda-like count. A candidate gets 1/k
  points for each ballot that ranks them k-th, for k up to N. Prints
  `points,name` from the highest.
- `jph2majority.pl election.json N`: how many ballots rank each candidate
  among their first N. Prints `count,name` from the highest.
- `jph2lengths.pl election.json`: how many ballots rank how many candidates.
  Prints `length,count`.
- `jph2incidence.pl election.json [1]`: a matrix of how many ballots rank both
  candidates i and j; without the second argument, how many rank neither. The
  diagonal with names goes to standard error.
- `tr2sankey.pl election.json counting.tr` and `tr2json.pl name`: turn a trace
  of the counting (`name.tr`: lines `original:`, `transferred:`, `elected:`,
  `removed:`) into data for a Sankey diagram of the transfers. `tr2json.pl`
  reads the candidates from `v3s1.json`. The app no longer writes such
  traces; it draws its own charts.
- `blt_to_case.js`: converts the first `*.blt` file in the current directory,
  the ballot format of OpenSTV, into a test case for `test/` and prints it.
  Run with Node.js from this directory.
- `counter_ostv_1.blt`, `counter_ostv_2.blt`: two small counterexamples in
  that format; the title inside each gives the expected result and the one
  OpenSTV computes.
