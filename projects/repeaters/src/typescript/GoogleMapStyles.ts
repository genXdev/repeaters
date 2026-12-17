import type { RepeaterThemeName } from "./RepeaterTheme.js";

const pc7xBlueGoogleMapStyles: any[] = [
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

const darkGoogleMapStyles: any[] = [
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

export function getGoogleMapStyles(theme: RepeaterThemeName): any[] {
  return theme === "pc7x-blue" ? pc7xBlueGoogleMapStyles : darkGoogleMapStyles;
}
