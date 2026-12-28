import type { RepeaterThemeName } from "../theming/RepeaterTheme.js";

export interface GoogleMapStyler {
  [property: string]: string | number;
}

export interface GoogleMapStyle {
  featureType?: string;
  elementType?: string;
  stylers: GoogleMapStyler[];
}

const pc7xBlueGoogleMapStyles: GoogleMapStyle[] = [
         {
             "featureType": "road.arterial",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "road.local",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "road.highway.controlled_access",
             "elementType": "geometry",
             "stylers": [
               { "color": "#89a3b4" },
               { "lightness": -41 },
               { "visibility": "on" }
             ]
         }, {
             "featureType": "transit",
             "elementType": "geometry",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "landscape.natural",
             "elementType": "geometry.fill",
             "stylers": [
               { "visibility": "on" },
               { "color": "#155ea8" },
               { "lightness": -33 }
             ]
         }, {
             "featureType": "administrative.locality",
             "elementType": "labels.text.fill",
             "stylers": [
               { "visibility": "on" },
               { "color": "#ffffff" }
             ]
         }, {
             "featureType": "administrative.locality",
             "elementType": "labels.text.stroke",
             "stylers": [
               { "visibility": "on" },
               { "color": "#155ea8" },
               { "lightness": -33 }
             ]
         }, {
             "featureType": "administrative.country",
             "elementType": "geometry.stroke",
             "stylers": [
               { "weight": 4.9 },
               { "color": "#cde2ff" },
               { "lightness": 7 }
             ]
         }, {
             "featureType": "administrative.province",
             "elementType": "geometry.stroke",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "landscape.man_made",
             "elementType": "geometry.fill",
             "stylers": [
               { "color": "#155ea8" },
               { "lightness": 17 }
             ]
         }, {
             "featureType": "poi.park",
             "elementType": "geometry.fill",
             "stylers": [
               { "color": "#155ea8" },
               { "lightness": -26 }
             ]
         }, {
             "featureType": "poi.business",
             "stylers": [
               { "color": "#205d7b" },
               { "lightness": -34 }
             ]
         }, {
             "featureType": "road.highway.controlled_access",
             "elementType": "geometry.fill",
             "stylers": [
               { "visibility": "on" },
               { "color": "#808080" },
               { "lightness": 15 },
               { "weight": 1.8 }
             ]
         }, {
             "featureType": "road.highway",
             "elementType": "geometry",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "road.highway.controlled_access",
             "elementType": "geometry",
             "stylers": [
               { "visibility": "on" }
             ]
         }, {
             "featureType": "road.highway.controlled_access",
             "elementType": "geometry",
             "stylers": [
               { "color": "#155ea8" }
             ]
         }, {
             "featureType": "poi.attraction",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "poi.school",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "poi.sports_complex",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "poi.government",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "poi.medical",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "poi.place_of_worship",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "transit.line",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "transit.station",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "water",
             "elementType": "geometry",
             "stylers": [
               { "visibility": "on" }
             ]
         }
    ];

const darkGoogleMapStyles: GoogleMapStyle[] = [
         {
             "featureType": "road.arterial",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "road.local",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "road.highway.controlled_access",
             "elementType": "geometry",
             "stylers": [
               { "color": "#4b5662" },
               { "visibility": "on" }
             ]
         }, {
             "featureType": "transit",
             "elementType": "geometry",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "landscape.natural",
             "elementType": "geometry.fill",
             "stylers": [
               { "visibility": "on" },
               { "color": "#242a30" }
             ]
         }, {
             "featureType": "administrative.locality",
             "elementType": "labels.text.fill",
             "stylers": [
               { "visibility": "on" },
               { "color": "#e0e0e0" }
             ]
         }, {
             "featureType": "administrative.locality",
             "elementType": "labels.text.stroke",
             "stylers": [
               { "visibility": "on" },
               { "color": "#1b2026" }
             ]
         }, {
             "featureType": "administrative.country",
             "elementType": "geometry.stroke",
             "stylers": [
               { "weight": 4.9 },
               { "color": "#7e8b98" }
             ]
         }, {
             "featureType": "administrative.province",
             "elementType": "geometry.stroke",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "landscape.man_made",
             "elementType": "geometry.fill",
             "stylers": [
               { "color": "#20252a" }
             ]
         }, {
             "featureType": "poi.park",
             "elementType": "geometry.fill",
             "stylers": [
               { "color": "#2b3a35" }
             ]
         }, {
             "featureType": "poi.business",
             "stylers": [
               { "color": "#2c2e31" }
             ]
         }, {
             "featureType": "road.highway.controlled_access",
             "elementType": "geometry.fill",
             "stylers": [
               { "visibility": "on" },
               { "color": "#6b7785" },
               { "weight": 1.8 }
             ]
         }, {
             "featureType": "road.highway",
             "elementType": "geometry",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "road.highway.controlled_access",
             "elementType": "geometry",
             "stylers": [
               { "visibility": "on" }
             ]
         }, {
             "featureType": "road.highway.controlled_access",
             "elementType": "geometry",
             "stylers": [
               { "color": "#3f4852" }
             ]
         }, {
             "featureType": "poi.attraction",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "poi.school",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "poi.sports_complex",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "poi.government",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "poi.medical",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "poi.place_of_worship",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "transit.line",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "transit.station",
             "stylers": [
               { "visibility": "off" }
             ]
         }, {
             "featureType": "water",
             "elementType": "geometry",
             "stylers": [
               { "visibility": "on" },
               { "color": "#17212b" }
             ]
         }
    ];

interface OpenFreeMapGoogleMapPalette {
  ground: string;
  urban: string;
  park: string;
  water: string;
  roadMinor: string;
  roadArterial: string;
  roadHighway: string;
  roadCasing: string;
  boundary: string;
  labelFill: string;
  labelStroke: string;
  roadLabelFill: string;
  roadLabelStroke: string;
  waterLabelFill: string;
  waterLabelStroke: string;
}

function createOpenFreeMapGoogleMapStyles(palette: OpenFreeMapGoogleMapPalette): GoogleMapStyle[] {
  return [
    { featureType: "landscape.natural", elementType: "geometry.fill", stylers: [{ color: palette.ground }] },
    { featureType: "landscape.man_made", elementType: "geometry.fill", stylers: [{ color: palette.urban }] },
    { featureType: "poi.park", elementType: "geometry.fill", stylers: [{ color: palette.park }] },
    { featureType: "water", elementType: "geometry.fill", stylers: [{ color: palette.water }] },
    { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: palette.waterLabelFill }] },
    { featureType: "water", elementType: "labels.text.stroke", stylers: [{ color: palette.waterLabelStroke }] },
    { featureType: "administrative", elementType: "labels.text.fill", stylers: [{ color: palette.labelFill }] },
    { featureType: "administrative", elementType: "labels.text.stroke", stylers: [{ color: palette.labelStroke }] },
    { featureType: "administrative.country", elementType: "geometry.stroke", stylers: [{ color: palette.boundary }, { weight: 2.5 }] },
    { featureType: "administrative.province", elementType: "geometry.stroke", stylers: [{ visibility: "off" }] },
    { featureType: "road", elementType: "labels.text.fill", stylers: [{ color: palette.roadLabelFill }] },
    { featureType: "road", elementType: "labels.text.stroke", stylers: [{ color: palette.roadLabelStroke }] },
    { featureType: "road.local", elementType: "geometry.fill", stylers: [{ color: palette.roadMinor }] },
    { featureType: "road.local", elementType: "geometry.stroke", stylers: [{ color: palette.roadMinor }] },
    { featureType: "road.arterial", elementType: "geometry.fill", stylers: [{ color: palette.roadArterial }] },
    { featureType: "road.arterial", elementType: "geometry.stroke", stylers: [{ color: palette.roadCasing }] },
    { featureType: "road.highway", elementType: "geometry.fill", stylers: [{ color: palette.roadHighway }] },
    { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: palette.roadCasing }] },
    { featureType: "road.highway.controlled_access", elementType: "geometry.fill", stylers: [{ color: palette.roadHighway }] },
    { featureType: "road.highway.controlled_access", elementType: "geometry.stroke", stylers: [{ color: palette.roadCasing }] },
    { featureType: "transit", elementType: "geometry", stylers: [{ visibility: "off" }] },
    { featureType: "poi.business", stylers: [{ visibility: "off" }] },
    { featureType: "poi.attraction", stylers: [{ visibility: "off" }] },
    { featureType: "poi.school", stylers: [{ visibility: "off" }] },
    { featureType: "poi.sports_complex", stylers: [{ visibility: "off" }] },
    { featureType: "poi.government", stylers: [{ visibility: "off" }] },
    { featureType: "poi.medical", stylers: [{ visibility: "off" }] },
    { featureType: "poi.place_of_worship", stylers: [{ visibility: "off" }] }
  ];
}

const positronGoogleMapStyles: GoogleMapStyle[] = createOpenFreeMapGoogleMapStyles({
  ground: "#f2f3f0",
  urban: "#eaeae5",
  park: "#e6e9e5",
  water: "#c2c8ca",
  roadMinor: "#e0e0e0",
  roadArterial: "#ffffff",
  roadHighway: "#ffffff",
  roadCasing: "#d5d5d5",
  boundary: "#b3b3b3",
  labelFill: "#000000",
  labelStroke: "#ffffff",
  roadLabelFill: "#666666",
  roadLabelStroke: "#ffffff",
  waterLabelFill: "#495e91",
  waterLabelStroke: "#ffffff"
});

const brightGoogleMapStyles: GoogleMapStyle[] = createOpenFreeMapGoogleMapStyles({
  ground: "#f8f4f0",
  urban: "#f2eae2",
  park: "#d8e8c8",
  water: "#aecfe2",
  roadMinor: "#ffffff",
  roadArterial: "#ffeeaa",
  roadHighway: "#ffcc88",
  roadCasing: "#e9ac77",
  boundary: "#a5a3b0",
  labelFill: "#000000",
  labelStroke: "#ffffff",
  roadLabelFill: "#666666",
  roadLabelStroke: "#ffffff",
  waterLabelFill: "#495e91",
  waterLabelStroke: "#ffffff"
});

const libertyGoogleMapStyles: GoogleMapStyle[] = createOpenFreeMapGoogleMapStyles({
  ground: "#f8f4f0",
  urban: "#e8dfd5",
  park: "#d8e8c8",
  water: "#9ebdff",
  roadMinor: "#ffffff",
  roadArterial: "#ffeeaa",
  roadHighway: "#ffcc88",
  roadCasing: "#e9ac77",
  boundary: "#686868",
  labelFill: "#000000",
  labelStroke: "#ffffff",
  roadLabelFill: "#666666",
  roadLabelStroke: "#ffffff",
  waterLabelFill: "#495e91",
  waterLabelStroke: "#ffffff"
});

const fiordGoogleMapStyles: GoogleMapStyle[] = createOpenFreeMapGoogleMapStyles({
  ground: "#45516e",
  urban: "#384563",
  park: "#4a6470",
  water: "#38435c",
  roadMinor: "#5a6a8c",
  roadArterial: "#3c4357",
  roadHighway: "#3c4357",
  roadCasing: "#5a6a8c",
  boundary: "#9cc2e8",
  labelFill: "#b2d3df",
  labelStroke: "#1b264f",
  roadLabelFill: "#8494c4",
  roadLabelStroke: "#2d3140",
  waterLabelFill: "#6a7ba0",
  waterLabelStroke: "#2d3140"
});

const openFreeMapDarkGoogleMapStyles: GoogleMapStyle[] = createOpenFreeMapGoogleMapStyles({
  ground: "#0c0c0c",
  urban: "#101010",
  park: "#202020",
  water: "#1b1b1d",
  roadMinor: "#181818",
  roadArterial: "#121212",
  roadHighway: "#000000",
  roadCasing: "#3c3c3c",
  boundary: "#3b3b3b",
  labelFill: "#656565",
  labelStroke: "#000000",
  roadLabelFill: "#5e5e5e",
  roadLabelStroke: "#000000",
  waterLabelFill: "#4a4a4a",
  waterLabelStroke: "#2b2b2b"
});

export function getGoogleMapStyles(theme: RepeaterThemeName): GoogleMapStyle[] {
  switch (theme) {
    case "pc7x-blue":
      return pc7xBlueGoogleMapStyles;
    case "positron":
      return positronGoogleMapStyles;
    case "bright":
      return brightGoogleMapStyles;
    case "liberty":
      return libertyGoogleMapStyles;
    case "fiord":
      return fiordGoogleMapStyles;
    case "openfreemap-dark":
      return openFreeMapDarkGoogleMapStyles;
    default:
      return darkGoogleMapStyles;
  }
}
