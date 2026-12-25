// Загрузка данных рецептов. Один источник для app.js и scale.js.
// Формат: data/index.json — { sections: [...], topics: [...], synonyms: [...], recipes: [{ id, file, topics }] }; каждый рецепт лежит в своём файле data/<file>.
// Темы рецептов (id тем) лежат в индексе, а не в файлах рецептов; результат: { recipes, sections, topics, recipeTopics, synonyms }.
// Результат кешируется: повторные вызовы load() не делают новых запросов.
(function () {
  'use strict';

  var BASE = 'data/';
  var promise = null;

  function getJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (res) {
      if (!res.ok) throw new Error(url + ': HTTP ' + res.status);
      return res.json();
    });
  }

  function load() {
    if (!promise) {
      promise = getJson(BASE + 'index.json').then(function (index) {
        var items = Array.isArray(index.recipes) ? index.recipes : [];
        return Promise.all(items.map(function (item) {
          return getJson(BASE + item.file);
        })).then(function (recipes) {
          var recipeTopics = {};
          items.forEach(function (item) {
            if (Array.isArray(item.topics) && item.topics.length) recipeTopics[String(item.id)] = item.topics;
          });
          return {
            recipes: recipes,
            sections: Array.isArray(index.sections) ? index.sections : [],
            topics: Array.isArray(index.topics) ? index.topics : [],
            recipeTopics: recipeTopics,
            synonyms: Array.isArray(index.synonyms) ? index.synonyms : []
          };
        });
      });
      // При ошибке следующий вызов попробует снова
      promise.catch(function () { promise = null; });
    }
    return promise;
  }

  window.RecipesData = { load: load };
})();
