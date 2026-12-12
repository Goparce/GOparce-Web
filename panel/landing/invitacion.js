/* Mantener el token fuera de URL, historial posterior y almacenamiento persistente. */
(()=>{const hash=new URLSearchParams(location.hash.slice(1));const token=hash.get('invitacion');if(token&&/^[a-f0-9]{64}$/.test(token)){window.GPInvitacion=token;history.replaceState(null,'',location.pathname+location.search);}})();
