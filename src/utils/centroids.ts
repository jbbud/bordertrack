import { Location } from '../types/travel'
import { COUNTRIES, COUNTRY_REGIONS, WorldRegion } from './locations'

type Coord = [number, number]

export const WORLD_PLACEHOLDER_COORDS: Coord = [20, 0]

export const US_STATE_CENTROIDS: Record<string, Coord> = {
  Alabama: [32.806671, -86.79113],
  Alaska: [61.370716, -152.404419],
  Arizona: [33.729759, -111.431221],
  Arkansas: [34.969704, -92.373123],
  California: [36.116203, -119.681564],
  Colorado: [39.059811, -105.311104],
  Connecticut: [41.597782, -72.755371],
  Delaware: [39.318523, -75.507141],
  Florida: [27.766279, -81.686783],
  Georgia: [33.040619, -83.643074],
  Hawaii: [21.094318, -157.498337],
  Idaho: [44.240459, -114.478828],
  Illinois: [40.349457, -88.986137],
  Indiana: [39.849426, -86.258278],
  Iowa: [42.011539, -93.210526],
  Kansas: [38.5266, -96.726486],
  Kentucky: [37.66814, -84.670067],
  Louisiana: [31.169546, -91.867805],
  Maine: [44.693947, -69.381927],
  Maryland: [39.063946, -76.802101],
  Massachusetts: [42.230171, -71.530106],
  Michigan: [43.326618, -84.536095],
  Minnesota: [45.694454, -93.900192],
  Mississippi: [32.741646, -89.678696],
  Missouri: [38.456085, -92.288368],
  Montana: [46.921925, -110.454353],
  Nebraska: [41.12537, -98.268082],
  Nevada: [38.313515, -117.055374],
  'New Hampshire': [43.452492, -71.563896],
  'New Jersey': [40.298904, -74.521011],
  'New Mexico': [34.840515, -106.248482],
  'New York': [42.165726, -74.948051],
  'North Carolina': [35.630066, -79.806419],
  'North Dakota': [47.528912, -99.784012],
  Ohio: [40.388783, -82.764915],
  Oklahoma: [35.565342, -96.928917],
  Oregon: [44.572021, -122.070938],
  Pennsylvania: [40.590752, -77.209755],
  'Rhode Island': [41.680893, -71.51178],
  'South Carolina': [33.856892, -80.945007],
  'South Dakota': [44.299782, -99.438828],
  Tennessee: [35.747845, -86.692345],
  Texas: [31.054487, -97.563461],
  Utah: [40.150032, -111.862434],
  Vermont: [44.045876, -72.710686],
  Virginia: [37.769337, -78.169968],
  Washington: [47.400902, -121.490494],
  'West Virginia': [38.491226, -80.954453],
  Wisconsin: [44.268543, -89.616508],
  Wyoming: [42.755966, -107.30249],
  'District of Columbia': [38.9072, -77.0369],
  'Puerto Rico': [18.2208, -66.5901],
}

const REGION_FALLBACK_CENTROIDS: Record<WorldRegion, Coord> = {
  'North America': [45, -100],
  'South America': [-15, -60],
  Caribbean: [18, -70],
  Europe: [50, 15],
  Africa: [0, 20],
  'Middle East': [29, 45],
  Asia: [35, 90],
  Oceania: [-20, 140],
}

const COUNTRY_CENTROID_OVERRIDES: Record<string, Coord> = {
  Argentina: [-38.4161, -63.6167],
  Australia: [-25.2744, 133.7751],
  Austria: [47.5162, 14.5501],
  Bahamas: [25.0343, -77.3963],
  Belgium: [50.5039, 4.4699],
  Belize: [17.1899, -88.4976],
  Brazil: [-14.235, -51.9253],
  Canada: [56.1304, -106.3468],
  Chile: [-35.6751, -71.543],
  China: [35.8617, 104.1954],
  Colombia: [4.5709, -74.2973],
  'Costa Rica': [9.7489, -83.7534],
  Cuba: [21.5218, -77.7812],
  Denmark: [56.2639, 9.5018],
  'Dominican Republic': [18.7357, -70.1627],
  Ecuador: [-1.8312, -78.1834],
  Finland: [61.9241, 25.7482],
  France: [46.2276, 2.2137],
  Germany: [51.1657, 10.4515],
  Greece: [39.0742, 21.8243],
  Guatemala: [15.7835, -90.2308],
  Iceland: [64.9631, -19.0208],
  India: [20.5937, 78.9629],
  Ireland: [53.1424, -7.6921],
  Israel: [31.0461, 34.8516],
  Italy: [41.8719, 12.5674],
  Jamaica: [18.1096, -77.2975],
  Japan: [36.2048, 138.2529],
  Mexico: [23.6345, -102.5528],
  Netherlands: [52.1326, 5.2913],
  'New Zealand': [-40.9006, 174.886],
  Norway: [60.472, 8.4689],
  Panama: [8.538, -80.7821],
  Peru: [-9.19, -75.0152],
  Portugal: [39.3999, -8.2245],
  Singapore: [1.3521, 103.8198],
  'South Africa': [-30.5595, 22.9375],
  'South Korea': [35.9078, 127.7669],
  Spain: [40.4637, -3.7492],
  Sweden: [60.1282, 18.6435],
  Switzerland: [46.8182, 8.2275],
  Taiwan: [23.6978, 120.9605],
  Thailand: [15.87, 100.9925],
  Turkey: [38.9637, 35.2433],
  'United Arab Emirates': [23.4241, 53.8478],
  'United Kingdom': [55.3781, -3.436],
  Uruguay: [-32.5228, -55.7658],
}

export const COUNTRY_CENTROIDS: Record<string, Coord> = COUNTRIES.reduce<Record<string, Coord>>(
  (centroids, country) => {
    const region = COUNTRY_REGIONS[country]
    centroids[country] =
      COUNTRY_CENTROID_OVERRIDES[country] ||
      (region ? REGION_FALLBACK_CENTROIDS[region] : WORLD_PLACEHOLDER_COORDS)
    return centroids
  },
  {}
)

export function hasSpecificLocationCentroid(location: Location): boolean {
  if (location.country === 'United States' && location.state) {
    return Boolean(US_STATE_CENTROIDS[location.state])
  }

  return Boolean(COUNTRY_CENTROID_OVERRIDES[location.country])
}

export function getRoughLocationCoords(location: Location): Coord | null {
  if (location.country === 'United States' && location.state) {
    return US_STATE_CENTROIDS[location.state] || null
  }

  return COUNTRY_CENTROIDS[location.country] || null
}

export function getFallbackLocationCoords(location: Location): Coord {
  return getRoughLocationCoords(location) || WORLD_PLACEHOLDER_COORDS
}

export function isPlaceholderCoords(coords: Coord): boolean {
  return coords[0] === WORLD_PLACEHOLDER_COORDS[0] && coords[1] === WORLD_PLACEHOLDER_COORDS[1]
}
