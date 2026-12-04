window.addEventListener('load', () => {
  window.SwaggerUIBundle({
    url: '/openapi.json', dom_id: '#swagger-ui', deepLinking: true,
    presets: [window.SwaggerUIBundle.presets.apis],
    supportedSubmitMethods: [], validatorUrl: null, persistAuthorization: false,
  });
});
