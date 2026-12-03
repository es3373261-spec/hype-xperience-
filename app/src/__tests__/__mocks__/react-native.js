const React = require('react');

const makeComp = (name) => {
  const Comp = React.forwardRef((props, ref) =>
    React.createElement(name, { ...props, ref }, props.children)
  );
  Comp.displayName = name;
  return Comp;
};

module.exports = {
  Platform: {
    OS: 'web',
    select: (obj) => (obj && (obj.web !== undefined ? obj.web : obj.default)),
  },
  StyleSheet: {
    create: (styles) => styles,
    flatten: (style) =>
      Array.isArray(style) ? Object.assign({}, ...style.filter(Boolean)) : style || {},
  },
  Animated: {
    Value: class {
      constructor(val) {
        this._val = val;
      }
      interpolate() {
        return '0deg';
      }
    },
    timing: () => ({
      start: (cb) => {
        if (cb) cb();
      },
      stop: () => {},
    }),
    View: makeComp('AnimatedView'),
  },
  Easing: {
    inOut: (fn) => fn,
    ease: (t) => t,
  },
  SafeAreaView: makeComp('SafeAreaView'),
  KeyboardAvoidingView: makeComp('KeyboardAvoidingView'),
  View: makeComp('View'),
  Text: makeComp('Text'),
  TextInput: makeComp('TextInput'),
  ScrollView: makeComp('ScrollView'),
  TouchableOpacity: makeComp('TouchableOpacity'),
  Modal: ({ visible, children, ...rest }) =>
    visible === false ? null : React.createElement('Modal', rest, children),
};
