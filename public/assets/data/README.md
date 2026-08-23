# Delhi-NCR eligibility boundary

`delhi-ncr-boundary.geojson` combines two sources:

- NCR membership is based on the National Capital Region Planning Board's
  published constituent-area list and 2018 region composition.
- District geometry is derived from the MIT-licensed
  [`geohacker/india`](https://github.com/geohacker/india) visualization data,
  whose district names follow the Registrar General of India.

The geometry predates several district splits. The build script intentionally
selects the former parent district whenever both resulting districts belong to
the NCR. The asset is suitable for this experience's browser eligibility gate;
production reward redemption should use a reviewed server-side boundary and an
audited location-verification policy.

Rebuild from a downloaded `india_district.geojson` with:

```sh
node scripts/build-ncr-boundary.mjs /path/to/india_district.geojson
```
