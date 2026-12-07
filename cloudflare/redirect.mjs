export default {
  fetch(request) {
    const url = new URL(request.url);
    url.protocol = 'https:';
    url.hostname = 'magna-urbis.org';
    url.port = '';
    return Response.redirect(url, 301);
  },
};
