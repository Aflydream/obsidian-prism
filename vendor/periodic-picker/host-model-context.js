// Host model providers are resolved without DOM reads or cached React state.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.__agPeriodicHostModelContext = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
    function read(startFiber) {
      if (!startFiber) return null;
      var selectorCtx = null;
      var innerPopoverProps = null;
      var outerPopoverProps = null;
      var conversationId = undefined;
      var hasConversationSelector = false;
      var globalModelCtx = null;
      var cur = startFiber;

      for (var step = 0; cur && step < 500; step += 1, cur = cur.return) {
        var props = cur.memoizedProps;
        if (!props || typeof props !== 'object') continue;
        if (!selectorCtx && props.value && typeof props.value === 'object') {
          var val = props.value;
          if (val.effortIndex instanceof Map && Array.isArray(val.modelOptions)) {
            selectorCtx = val;
          }
        }
        if (
          typeof props.setIsOpen === 'function' &&
          typeof props.setSelectedModel === 'function' &&
          Array.isArray(props.modelOptions)
        ) {
          if (!innerPopoverProps) innerPopoverProps = props;
          outerPopoverProps = props;
        }
        if (!hasConversationSelector && 'conversationId' in props && 'placement' in props) {
          hasConversationSelector = true;
          conversationId = props.conversationId;
        }
        if (
          !globalModelCtx &&
          props.value &&
          typeof props.value === 'object' &&
          typeof props.value.setModelConfigByLabelForConversation === 'function'
        ) {
          globalModelCtx = props.value;
        }
        if (selectorCtx && outerPopoverProps && hasConversationSelector && globalModelCtx) {
          break;
        }
      }

      if (!selectorCtx && !innerPopoverProps && !outerPopoverProps && !globalModelCtx) return null;

      var modelOptions =
        (outerPopoverProps && outerPopoverProps.modelOptions) ||
        (innerPopoverProps && innerPopoverProps.modelOptions) ||
        (selectorCtx && selectorCtx.modelOptions) ||
        (globalModelCtx && globalModelCtx.visibleModelConfigs) ||
        [];

      var selectedModel =
        (outerPopoverProps && outerPopoverProps.selectedModel) ||
        (innerPopoverProps && innerPopoverProps.selectedModel) ||
        (selectorCtx && selectorCtx.selectedModel) ||
        (globalModelCtx &&
          (hasConversationSelector && typeof globalModelCtx.getModelConfigForConversation === 'function'
            ? globalModelCtx.getModelConfigForConversation(conversationId)
            : globalModelCtx.currentModelConfig)) ||
        null;

      var pickFn = function (obj, key) {
        return obj && typeof obj[key] === 'function' ? obj[key] : null;
      };

      var orchPlanners =
        selectorCtx && Array.isArray(selectorCtx.orchestratorPlanners) ? selectorCtx.orchestratorPlanners : null;
      var orchPlannerIndex =
        selectorCtx && selectorCtx.orchestratorPlannerIndex instanceof Map
          ? selectorCtx.orchestratorPlannerIndex
          : null;
      var orchDef = (selectorCtx && selectorCtx.orchestratorDefaultPlanner) || null;
      var orchPick =
        selectorCtx && selectorCtx.orchestratorPick && typeof selectorCtx.orchestratorPick === 'object'
          ? selectorCtx.orchestratorPick
          : null;

      return {
        effortIndex: selectorCtx && selectorCtx.effortIndex instanceof Map ? selectorCtx.effortIndex : null,
        modelOptions: modelOptions,
        selectedModel: selectedModel,
        orchestratorPlanners: orchPlanners,
        orchestratorPlannerIndex: orchPlannerIndex,
        orchestratorDefaultPlanner: orchDef,
        orchestratorPick: orchPick,
        conversationId: conversationId,
        setModelConfigByLabelForConversation: pickFn(globalModelCtx, 'setModelConfigByLabelForConversation'),
        setCurrentModelConfigByLabel: pickFn(globalModelCtx, 'setCurrentModelConfigByLabel'),
        unwrappedSetSelectedModel:
          pickFn(outerPopoverProps, 'setSelectedModel') ||
          pickFn(innerPopoverProps, 'setSelectedModel') ||
          pickFn(selectorCtx, 'setSelectedModel'),
        setIsOpen:
          pickFn(outerPopoverProps, 'setIsOpen') ||
          pickFn(innerPopoverProps, 'setIsOpen') ||
          pickFn(selectorCtx, 'setIsOpen'),
      };
    }

  // Opening a menu does not need to resolve effort maps, planners or selected models.
  function readOpenSetter(startFiber) {
    var setter = null;
    for (var cur = startFiber, step = 0; cur && step < 500; cur = cur.return, step += 1) {
      var p = cur.memoizedProps;
      if (!p || typeof p !== 'object') continue;
      if (typeof p.setIsOpen === 'function' && typeof p.setSelectedModel === 'function' && Array.isArray(p.modelOptions)) setter = p.setIsOpen;
      else if (!setter && p.value && p.value.effortIndex instanceof Map && Array.isArray(p.value.modelOptions) && typeof p.value.setIsOpen === 'function') setter = p.value.setIsOpen;
    }
    return setter;
  }
  return { read: read, readOpenSetter: readOpenSetter };
});
