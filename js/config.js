// Friends connect browser to browser. A small public "introduction" server
// (PeerJS, free) helps them find each other; game data does not pass through it
// unless two networks can't connect directly, when a relay is used.
//
// {} means the free public PeerJS server. To run your own, install the `peer`
// npm package somewhere and use for example:
//   { host: 'peer.example.com', port: 443, path: '/', secure: true }
export const PEER_OPTIONS = {};
