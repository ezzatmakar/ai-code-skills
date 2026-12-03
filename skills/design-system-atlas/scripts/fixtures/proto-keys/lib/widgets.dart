import 'package:flutter/material.dart';

class ProtoBox extends StatelessWidget {
  const ProtoBox({super.key});

  @override
  Widget build(BuildContext context) {
    return AnimatedContainer(
      duration: const Duration(milliseconds: 200),
      curve: Curves.constructor,
      color: Colors.constructor,
      child: Text('x', style: TextStyle(color: Colors.__proto__)),
    );
  }
}
