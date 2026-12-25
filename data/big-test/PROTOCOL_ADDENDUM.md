# Addendum, written after work on TUNE and BEFORE the TEST half was opened
Seen so far: only TUNE (even-hash buoys, start before 1 June 2022).

What TUNE showed: buoys that still carry their 15 m deep sail move differently from the surface ones. A missing boat floats at the surface, so **the headline test uses surface buoys only (sail lost for all 24 h)**. Results for all buoys together are reported beside it.

Frozen before TEST:
- **a** expanding square around the last seen point.
- **b** the app as it is (alpha 1.15, five-point stencil, travel paid).
- **n1** new drift: truth = A x (path through the full current field, no 1.15) + B x (mean 10 m wind over 24 h), A and B complex, mirrored south of the equator, least squares on TUNE. Then the same expanding square.
- **n2** the same drift with a creeping line instead of the square: if predicted drift is under 7 km, square; otherwise parallel lines across the drift direction, 4 km apart, the first one 8 km before the predicted point (not before the last seen point), moving outward. Line length 16 km, or 12 km if predicted drift is over 22 km. For another tank L, lengths scale with sqrt(L/120).
- **n3** (small extra test) n1 plus 0.37 x the error that the same model made for another buoy within 25 km on the day before.
- Rejected on TUNE: gradient boosting (no gain over the two-coefficient formula), a pattern book with many shapes (overfitted).

Main comparison: found(b) - found(a), then found(n2) - found(b), 120 km, surface buoys, TEST. 95% ranges by resampling whole buoys, 4,000 times.
Fri Dec 25 17:02:19 UTC 2026
