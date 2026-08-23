import fs from 'node:fs';
import path from 'node:path';

const sourcePath = process.argv[2];
const destinationPath = process.argv[3] ?? 'public/assets/data/delhi-ncr-boundary.geojson';

if (!sourcePath) {
    throw new Error('Usage: node scripts/build-ncr-boundary.mjs <india-district.geojson> [destination]');
}

const officialDistricts = Object.freeze({
    Delhi: ['Delhi'],
    // The source geometry predates several district splits. Selecting the
    // parent districts includes the current NCR districts Nuh, Palwal and
    // Charkhi Dadri without introducing non-NCR territory.
    Haryana: [
        'Bhiwani', 'Faridabad', 'Gurgaon', 'Jhajjar', 'Jind', 'Karnal',
        'Mahendragarh', 'Panipat', 'Rewari', 'Rohtak', 'Sonepat',
    ],
    // Hapur and Shamli are represented by their former parent districts,
    // Ghaziabad and Muzaffarnagar, respectively.
    'Uttar Pradesh': [
        'Baghpat', 'Bulandshahr', 'Gautam Buddha Nagar', 'Ghaziabad',
        'Meerut', 'Muzaffarnagar',
    ],
    Rajasthan: ['Alwar', 'Bharatpur'],
});

const source = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
const features = source.features
    .filter((feature) => officialDistricts[feature.properties?.NAME_1]
        ?.includes(feature.properties?.NAME_2))
    .map((feature) => ({
        type: 'Feature',
        properties: {
            state: feature.properties.NAME_1,
            sourceDistrict: feature.properties.NAME_2,
        },
        geometry: feature.geometry,
    }));

if (features.length !== 20) {
    throw new Error(`Expected 20 source district geometries, found ${features.length}`);
}

const output = {
    type: 'FeatureCollection',
    name: 'Delhi National Capital Region eligibility boundary',
    metadata: {
        schemaVersion: 1,
        revision: 'ncrpb-2018-composition__rgi-2019-geometry',
        designationSource: 'https://ncrpb.nic.in/rationale.html',
        districtListSource: 'https://ncrpb.nic.in/districts.html',
        geometrySource: 'https://github.com/geohacker/india/tree/master/district',
        geometryLicense: 'MIT',
        note: 'NCR designation follows NCRPB. Visualization geometry follows Registrar General of India district names and predates some district splits.',
    },
    features,
};

fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
fs.writeFileSync(destinationPath, `${JSON.stringify(output)}\n`);
console.log(`Wrote ${features.length} NCR source geometries to ${destinationPath}`);
